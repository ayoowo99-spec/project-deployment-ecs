# Deploy a Web Application on AWS ECS using EC2, Docker, ECR & Load Balancer

Mini project for the Cloudboosta Advanced DevOps Bootcamp (2026, Cohort 3). A Node.js web app is
containerised with Docker, stored in Amazon ECR, run as two ECS tasks on an EC2 container instance,
and exposed publicly through an Application Load Balancer.

Region used throughout: `eu-west-2` (London).

Full write-up, including challenges and security notes: **[report.pdf](report.pdf)**

## Architecture

![Architecture diagram](diagram.png)

Requests flow from the user through the internet gateway to the ALB, which forwards to a target group
and on to whichever ECS task is healthy. Both tasks run on the same EC2 container instance, each on
its own ephemeral host port.

## Repository layout

```
project-deployment-ecs/
├── app/
│   ├── server.js            Node.js app, no external dependencies
│   └── package.json
├── screenshots/
│   ├── ecr.png              ECR repository with the pushed image
│   ├── ecs-task.png         Task definition, port mapping 0:8080
│   ├── alb.png              Target group, both targets healthy
│   ├── app-screen.png       App served via the ALB DNS name
│   ├── app-screen-2.png     Second task serving the same URL
│   └── local-test.png       Container validated locally before pushing
├── Dockerfile
├── taskdef.json
├── diagram.png
├── teardown.sh              Scripted teardown, see step 8
├── report.pdf
└── README.md
```

## 1. Build and test locally

```bash
docker build -t ecs-demo-app .
docker run --rm -p 8080:8080 ecs-demo-app
curl -i http://localhost:8080/health
```

Open `http://localhost:8080` in a browser. The page prints the container hostname, which is what
proves the ALB is routing to a container once you are on AWS.

> **On an Apple Silicon Mac, add `--platform linux/amd64` to `docker build`.** ECS container
> instances are x86_64. An arm64 image pulls successfully and then dies at runtime with
> `exec format error`. Verify before pushing:
> `docker image inspect ecs-demo-app --format '{{.Os}}/{{.Architecture}}'`

## 2. Push the image to Amazon ECR

Set your account ID and region once:

```bash
export AWS_REGION=eu-west-2
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export REPO=ecs-demo-app
```

Create the repository and push:

```bash
aws ecr create-repository --repository-name $REPO --region $AWS_REGION \
  --image-scanning-configuration scanOnPush=true

aws ecr get-login-password --region $AWS_REGION \
  | docker login --username AWS --password-stdin $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com

docker tag ${REPO}:latest ${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO}:latest
docker push ${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO}:latest
```

> **Use `${REPO}` with braces, not `$REPO`.** In zsh, `$VAR:l` is a history modifier meaning
> "lowercase this variable", so `$REPO:latest` silently becomes `ecs-demo-appatest` and the tag
> fails with a confusing `No such image` error.

**Screenshot:** ECR repository showing the pushed image tag and digest → `screenshots/ecr.png`

## 3. Create the ECS cluster (EC2 launch type)

In the console: **ECS → Clusters → Create cluster → Infrastructure: Fargate and Self-managed
instances**.

- Auto Scaling group, on-demand, `t3.small`
- **AMI: Amazon Linux 2023** — check this field. The wizard may pre-select
  *Amazon Linux 2023 GPU x86_64*, which forces expensive GPU instance types. The arm64 variants in
  the same dropdown are incompatible with an amd64 image.
- **Subnets: public subnets only.** The wizard may also pre-select private subnets from other
  projects. Instances launched there have no route to an internet gateway, so the ECS agent cannot
  register and the image pull fails — while the EC2 console still shows a healthy running instance.
- **Auto-assign public IP: on.** Required for the same reason, since these subnets have no NAT gateway.
- Desired capacity: min 1, max 2. Root volume 30 GiB. Key pair optional.

Wait for the container instance to register before continuing:

```bash
aws ecs describe-clusters --clusters ecs-demo-cluster --region $AWS_REGION \
  --query 'clusters[0].registeredContainerInstancesCount'
```

## 4. Register the task definition

Edit `taskdef.json` and replace `<AWS_ACCOUNT_ID>` with your account ID, then:

```bash
sed -i '' "s/<AWS_ACCOUNT_ID>/$ACCOUNT_ID/g" taskdef.json   # macOS
aws ecs register-task-definition --cli-input-json file://taskdef.json --region $AWS_REGION
```

`hostPort: 0` is the important line: it gives each task a random ephemeral host port so the ALB
target group can register several tasks on the same EC2 instance.

**Screenshot:** task definition revision, container settings and port mapping → `screenshots/ecs-task.png`

## 5. Create the Application Load Balancer

**EC2 → Load Balancers → Create → Application Load Balancer**

- Internet-facing, IPv4, at least two public subnets in different Availability Zones
- Security group `alb-sg`: inbound HTTP 80 from `0.0.0.0/0`
- Target group: type **Instance**, protocol HTTP port 8080 (overridden by dynamic mapping), health
  check path `/health`

Then edit the **container instance** security group so it accepts the ephemeral port range from
`alb-sg` only:

- Type: Custom TCP, ports **32768–65535**, source: `alb-sg`

Skipping this rule is the most common reason targets stay unhealthy, and it produces no useful
diagnostic.

**Screenshot:** ALB details plus target group with healthy targets → `screenshots/alb.png`

## 6. Create the ECS service

**Cluster → Services → Create**

- Launch type: EC2
- Task definition `ecs-demo-task`, desired tasks: 2
- Load balancing: attach the existing target group, container `ecs-demo-app:8080`

## 7. Test and validate

```bash
aws elbv2 describe-load-balancers --region $AWS_REGION \
  --query 'LoadBalancers[0].DNSName' --output text
```

Visit that DNS name in a browser. Refresh a few times: the container hostname should alternate
between the two tasks, which demonstrates load balancing. Confirm `/health` returns 200 and that
logs are arriving in CloudWatch under `/ecs/ecs-demo-task`.

```bash
aws elbv2 describe-target-health --target-group-arn $TG_ARN --region $AWS_REGION \
  --query 'TargetHealthDescriptions[*].{Port:Target.Port,State:TargetHealth.State}' --output table
```

**Screenshot:** the app in a browser with the ALB DNS name visible in the address bar →
`screenshots/app-screen.png`

## 8. Tear down

`teardown.sh` handles the first three steps. Order matters.

```bash
./teardown.sh
```

1. Scale the service to zero, then delete it
2. Delete the load balancer, then the target group (the target group cannot be deleted while the ALB
   still references it, so allow time between the two)
3. **Delete the CloudFormation stack** named `Infra-ECS-Cluster-<cluster-name>-*`

Step 3 is the one that catches people out. `aws ecs delete-cluster` fails with
`ClusterContainsContainerInstancesException` while instances are still registered, and deleting the
cluster does **not** remove the Auto Scaling group — so the instance would simply be relaunched.
Deleting the CloudFormation stack removes the launch template, the ASG and the instance together.

4. Delete the cluster once the instance is gone
5. Revoke the ephemeral-port rule referencing `alb-sg`, then delete `alb-sg` (deleting it first fails
   with `DependencyViolation`)

Then verify. All three should return empty:

```bash
aws ec2 describe-instances --region $AWS_REGION \
  --filters "Name=instance-state-name,Values=running,pending" \
  --query 'Reservations[].Instances[].InstanceId' --output text
aws autoscaling describe-auto-scaling-groups --region $AWS_REGION \
  --query 'AutoScalingGroups[*].AutoScalingGroupName' --output text
aws elbv2 describe-load-balancers --region $AWS_REGION \
  --query 'LoadBalancers[*].LoadBalancerName' --output text
```

The ALB and the EC2 instances are the expensive parts. The ECR repository costs a few pence per month
and can be left in place.

## Security

- `ecsTaskExecutionRole` grants only ECR image pull and CloudWatch Logs write
- The container runs as the unprivileged `node` user, not root
- `alb-sg` is the only source allowed to reach the container instances, and only on the ephemeral
  port range
- Container instances sit behind the ALB; no inbound HTTP from the internet directly
- ECR has scan-on-push enabled and encrypts images at rest with AES256
- `:latest` is used here for simplicity; an immutable version tag or digest reference is preferable
  in production so that deployments are reproducible and rollbacks unambiguous
