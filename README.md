# Deploy a Web Application on AWS ECS using EC2, Docker, ECR & Load Balancer

Mini project for the Advanced DevOps Bootcamp (2026 Cohort 3). A Node.js web app is
containerised with Docker, stored in Amazon ECR, run as an ECS task on EC2 container
instances, and exposed publicly through an Application Load Balancer.

Region used throughout: `eu-west-2` (London).

## Repository layout

```
project-deployment-ecs/
├── app/
│   ├── server.js
│   └── package.json
├── screenshots/
│   ├── ecr.png
│   ├── ecs-task.png
│   ├── alb.png
│   └── app-screen.png
├── Dockerfile
├── taskdef.json
├── diagram.png
└── report.pdf
```

## 1. Build and test locally

```bash
docker build -t ecs-demo-app .
docker run --rm -p 8080:8080 ecs-demo-app
curl -i http://localhost:8080/health
```

Open `http://localhost:8080` in a browser. The page prints the container hostname,
which is what proves the ALB is routing to a container once you are on AWS.

## 2. Push the image to Amazon ECR

Set your account ID and region once:

```bash
export AWS_REGION=eu-west-2
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export REPO=ecs-demo-app
```

Create the repository and push:

```bash
aws ecr create-repository --repository-name $REPO --region $AWS_REGION

aws ecr get-login-password --region $AWS_REGION \
  | docker login --username AWS --password-stdin $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com

docker tag $REPO:latest $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest
docker push $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$REPO:latest
```

**Screenshot:** ECR repository showing the pushed image tag and digest → `screenshots/ecr.png`

If you build on an Apple Silicon Mac, add `--platform linux/amd64` to `docker build`,
otherwise the image will not run on x86 ECS instances.

## 3. Create the ECS cluster (EC2 launch type)

In the console: **ECS → Clusters → Create cluster → Infrastructure: Amazon EC2 instances**.

- Auto Scaling group, on-demand, `t3.small`
- Amazon Linux 2023 ECS-optimised AMI (the wizard selects this)
- VPC with **at least two public subnets in different Availability Zones** (the ALB needs two)
- Desired capacity: 1 or 2 instances
- Key pair: optional, useful for SSH debugging

Wait for the container instance to register with the cluster before continuing.

## 4. Register the task definition

Edit `taskdef.json` and replace `<AWS_ACCOUNT_ID>` with your account ID, then:

```bash
sed -i '' "s/<AWS_ACCOUNT_ID>/$ACCOUNT_ID/g" taskdef.json   # macOS
aws ecs register-task-definition --cli-input-json file://taskdef.json --region $AWS_REGION
```

`hostPort: 0` is the important line: it gives each task a random ephemeral host port so
the ALB target group can register several tasks on the same EC2 instance.

**Screenshot:** task definition revision, container settings and port mapping → `screenshots/ecs-task.png`

## 5. Create the Application Load Balancer

**EC2 → Load Balancers → Create → Application Load Balancer**

- Internet-facing, IPv4, two public subnets
- Security group `alb-sg`: inbound HTTP 80 from `0.0.0.0/0`
- Target group: type **Instance**, protocol HTTP port 8080 (the port is overridden by
  dynamic mapping), health check path `/health`

Then edit the **container instance** security group so it accepts traffic on the
ephemeral port range from `alb-sg` only:

- Type: Custom TCP, ports **32768–65535**, source: `alb-sg`

Skipping this rule is the most common reason targets stay unhealthy.

**Screenshot:** ALB details plus target group with healthy targets → `screenshots/alb.png`

## 6. Create the ECS service

**Cluster → Services → Create**

- Launch type: EC2
- Task definition: `ecs-demo-task`, desired tasks: 2
- Load balancing: attach the existing target group, container `ecs-demo-app:8080`

## 7. Test and validate

```bash
aws elbv2 describe-load-balancers --region $AWS_REGION \
  --query 'LoadBalancers[0].DNSName' --output text
```

Visit that DNS name in a browser. Refresh a few times: the container hostname should
alternate between the two tasks, which demonstrates load balancing. Check
`/health` returns 200 and confirm logs are arriving in CloudWatch under
`/ecs/ecs-demo-task`.

**Screenshot:** the app in a browser with the ALB DNS name visible in the address bar → `screenshots/app-screen.png`

## 8. Tear down

```bash
aws ecs update-service --cluster <cluster> --service <service> --desired-count 0 --region $AWS_REGION
```

Then delete the service, the ALB and target group, the cluster (which removes the
Auto Scaling group), and the ECR repository. Leaving the ALB and EC2 instances
running is the expensive part.

## Security notes for the report

- `ecsTaskExecutionRole` grants only ECR pull and CloudWatch Logs write permissions
- Container runs as the non-root `node` user
- ALB security group is the only source allowed to reach the container instances
- Container instances sit behind the ALB; no inbound HTTP from the internet directly
- Image tags are immutable per push; `:latest` is used here for simplicity but a
  digest or version tag is preferable in production
