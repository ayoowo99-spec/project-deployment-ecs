#!/bin/bash
# Teardown for ECS mini project. Run from project root.
set -x
REGION=eu-west-2
CLUSTER=ecs-demo-cluster
SERVICE=ecs-demo-service

# 1. Scale service to zero, then delete it
aws ecs update-service --cluster $CLUSTER --service $SERVICE --desired-count 0 --region $REGION
sleep 30
aws ecs delete-service --cluster $CLUSTER --service $SERVICE --force --region $REGION

# 2. Delete listener, ALB, then target group
LB_ARN=$(aws elbv2 describe-load-balancers --names ecs-demo-alb --region $REGION --query 'LoadBalancers[0].LoadBalancerArn' --output text)
aws elbv2 delete-load-balancer --load-balancer-arn $LB_ARN --region $REGION
sleep 30
TG_ARN=$(aws elbv2 describe-target-groups --names ecs-demo-tg --region $REGION --query 'TargetGroups[0].TargetGroupArn' --output text)
aws elbv2 delete-target-group --target-group-arn $TG_ARN --region $REGION

# 3. Delete the cluster (removes the capacity provider's ASG)
aws ecs delete-cluster --cluster $CLUSTER --region $REGION

echo "Now CHECK MANUALLY in the console:"
echo " - EC2 Auto Scaling groups (cluster deletion does not always remove these)"
echo " - EC2 instances terminated"
echo " - CloudFormation stack from the cluster wizard deleted"
