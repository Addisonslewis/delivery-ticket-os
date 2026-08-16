#!/usr/bin/env bash
# Creates EC2 + security group + Elastic IP for self-hosted Supabase.
# macOS/Linux bash equivalent of launch-ec2.ps1 (that one is Windows-only).
#
# Prerequisites: AWS CLI v2 installed and configured (`aws configure`,
# region us-west-2, IAM access key — not root).
#
# Usage:
#   ./infra/aws/scripts/launch-ec2.sh
#
# Override any default via env var, e.g.:
#   REGION=us-west-2 KEY_NAME=healthtech-tracker-key ./infra/aws/scripts/launch-ec2.sh
set -euo pipefail

REGION="${REGION:-us-west-2}"
KEY_NAME="${KEY_NAME:-healthtech-tracker-key}"
INSTANCE_TYPE="${INSTANCE_TYPE:-t4g.small}"
SG_NAME="${SG_NAME:-healthtech-supabase-sg}"
INSTANCE_NAME="${INSTANCE_NAME:-healthtech-supabase}"
PEM_PATH="${PEM_PATH:-$HOME/.ssh/${KEY_NAME}.pem}"

command -v aws >/dev/null 2>&1 || { echo "AWS CLI not found. Install with: brew install awscli"; exit 1; }

echo "==> Verifying AWS CLI identity"
aws sts get-caller-identity --region "$REGION"

MY_IP="$(curl -fsSL https://checkip.amazonaws.com | tr -d '[:space:]')"
echo "Your public IP: $MY_IP"

VPC_ID="$(aws ec2 describe-vpcs --region "$REGION" \
  --filters "Name=isDefault,Values=true" \
  --query "Vpcs[0].VpcId" --output text)"
SUBNET_ID="$(aws ec2 describe-subnets --region "$REGION" \
  --filters "Name=vpc-id,Values=$VPC_ID" "Name=default-for-az,Values=true" \
  --query "Subnets[0].SubnetId" --output text)"

echo "==> Security group"
SG_ID="$(aws ec2 describe-security-groups --region "$REGION" \
  --filters "Name=group-name,Values=$SG_NAME" \
  --query "SecurityGroups[0].GroupId" --output text 2>/dev/null || true)"
if [[ -z "$SG_ID" || "$SG_ID" == "None" ]]; then
  SG_ID="$(aws ec2 create-security-group --region "$REGION" \
    --group-name "$SG_NAME" --description "Delivery Ticket OS - self-hosted Supabase" \
    --vpc-id "$VPC_ID" --query GroupId --output text)"
  echo "Created security group: $SG_ID"
else
  echo "Using existing security group: $SG_ID"
fi

ensure_sg_rule() {
  local port="$1" cidr="$2"
  aws ec2 authorize-security-group-ingress --region "$REGION" \
    --group-id "$SG_ID" --protocol tcp --port "$port" --cidr "$cidr" \
    >/dev/null 2>&1 || true
}
# SSH restricted to your current IP only. 80/443 public for the eventual
# Caddy/HTTPS domain. 8000 public for Kong (the API) — 5432 is deliberately
# NEVER opened here; Postgres stays reachable only from inside the box.
ensure_sg_rule 22 "$MY_IP/32"
ensure_sg_rule 80 "0.0.0.0/0"
ensure_sg_rule 443 "0.0.0.0/0"
ensure_sg_rule 8000 "0.0.0.0/0"

echo "==> Key pair"
mkdir -p "$(dirname "$PEM_PATH")"
if [[ ! -f "$PEM_PATH" ]]; then
  aws ec2 create-key-pair --region "$REGION" --key-name "$KEY_NAME" \
    --query "KeyMaterial" --output text > "$PEM_PATH"
  chmod 400 "$PEM_PATH"
  echo "Saved key: $PEM_PATH"
else
  echo "Using existing key: $PEM_PATH"
fi

echo "==> Latest Ubuntu 22.04 ARM64 AMI"
AMI_ID="$(aws ec2 describe-images --region "$REGION" --owners 099720109477 \
  --filters "Name=name,Values=ubuntu/images/hvm-ssd/ubuntu-jammy-22.04-arm64-server-*" \
    "Name=state,Values=available" \
  --query "sort_by(Images, &CreationDate)[-1].ImageId" --output text)"

echo "==> Launching $INSTANCE_TYPE with AMI $AMI_ID"
INSTANCE_ID="$(aws ec2 run-instances --region "$REGION" \
  --image-id "$AMI_ID" \
  --instance-type "$INSTANCE_TYPE" \
  --key-name "$KEY_NAME" \
  --security-group-ids "$SG_ID" \
  --subnet-id "$SUBNET_ID" \
  --block-device-mappings "DeviceName=/dev/sda1,Ebs={VolumeSize=30,Encrypted=true,DeleteOnTermination=false}" \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$INSTANCE_NAME}]" \
  --query "Instances[0].InstanceId" --output text)"

echo "Waiting for instance $INSTANCE_ID to be running..."
aws ec2 wait instance-running --region "$REGION" --instance-ids "$INSTANCE_ID"

echo "==> Elastic IP"
ALLOC_ID="$(aws ec2 allocate-address --region "$REGION" --domain vpc --query AllocationId --output text)"
aws ec2 associate-address --region "$REGION" --instance-id "$INSTANCE_ID" --allocation-id "$ALLOC_ID" >/dev/null
EIP="$(aws ec2 describe-addresses --region "$REGION" --allocation-ids "$ALLOC_ID" \
  --query "Addresses[0].PublicIp" --output text)"

cat <<EOF

EC2 ready.
  Instance:    $INSTANCE_ID
  Elastic IP:  $EIP
  Sec. group:  $SG_ID
  SSH:         ssh -i "$PEM_PATH" ubuntu@$EIP

Next steps:
  1. scp -i "$PEM_PATH" -r infra/aws/scripts infra/aws/docker ubuntu@${EIP}:/tmp/healthtech-infra/
  2. scp -i "$PEM_PATH" -r supabase ubuntu@${EIP}:/tmp/healthtech-repo/
  3. ssh -i "$PEM_PATH" ubuntu@$EIP 'REPO_ROOT=/tmp/healthtech-repo bash /tmp/healthtech-infra/scripts/remote-setup-all.sh'
EOF

cat > infra/aws/EC2-INSTANCE-RECORD.txt <<EOF
Delivery Ticket OS — EC2 instance, $(date -u +"%Y-%m-%d %H:%M UTC")
Instance ID: $INSTANCE_ID
Elastic IP:  $EIP
Security group: $SG_ID ($SG_NAME)
SSH key: $PEM_PATH
Supabase API (once bootstrapped): http://$EIP:8000
EOF
echo "Wrote infra/aws/EC2-INSTANCE-RECORD.txt"
