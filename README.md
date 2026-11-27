# Delma Garment Factory

A bulk apparel storefront and staff portal. Customers submit quote requests with garment type, quantity, specifications, and target date. Staff confirm customer-approved quotes, track production stages, manage materials and reorder levels, and log payments against order balances. Administrators create, disable, and re-enable staff accounts. Disabling an account or changing its password revokes its sessions.

Payments are recorded after receipt through another channel. The storefront uses illustrative photos and proposed garment categories. The form saves submissions directly to the staff portal.

## Run locally

Use Node.js 24 or later. Run these commands from the project directory in PowerShell. Use an address you control for the first administrator.

```powershell
(Read-Host 'New administrator password (12+ characters)' -MaskInput) | node create-admin.mjs owner@example.com 'Factory Administrator'
node local.mjs
```

Open http://127.0.0.1:4173/ for the storefront and http://127.0.0.1:4173/staff for sign-in. The local server binds to loopback and stores records in `delma.sqlite`. Set `DELMA_DB_PATH` to use a different database file. Startup upgrades an existing Delma database in place. Run `node tests/smoke.mjs` to exercise the application with a temporary database.

## Deploy to AWS

The Terraform configuration creates a VPC, public Application Load Balancer with HTTPS, ECR repository, EC2 application instance, and encrypted EBS data volume. AWS Systems Manager provides shell access. The EC2 security group only accepts app traffic from the load balancer. The infrastructure runs a single application instance and can briefly go offline during a release.

Prerequisites are an AWS account and credentials with provisioning access, Terraform 1.8 or later, an AWS CLI, a Docker engine, and an issued ACM certificate for your chosen domain in the deployment region. Copy `terraform/deployment.tfvars.example` to `terraform/deployment.tfvars`, then set the domain, region, certificate ARN, and optional Route 53 zone ID. Run these commands from the project root in Bash, replacing the region if you selected another.

```bash
region=eu-west-2
release=2026-11-25-1
terraform -chdir=terraform init
terraform -chdir=terraform apply -var-file=deployment.tfvars -target=aws_ecr_repository.app
repo=$(terraform -chdir=terraform output -raw repository_url)
registry=${repo%%/*}
aws ecr get-login-password --region "$region" | docker login --username AWS --password-stdin "$registry"
docker build --platform linux/amd64 -t "$repo:$release" .
docker push "$repo:$release"
digest=$(aws ecr describe-images --region "$region" --repository-name "${repo#*/}" \
  --image-ids imageTag="$release" --query 'imageDetails[0].imageDigest' --output text)
terraform -chdir=terraform plan -var-file=deployment.tfvars -var="image_digest=$digest" -out=delma.tfplan
terraform -chdir=terraform apply delma.tfplan
```

Store the deployed digest in your deployment variables for subsequent Terraform runs. For a new release, push a new immutable tag and repeat the digest, plan, and apply steps. Keep the Terraform state in a secured backend or a protected location. If DNS is managed outside Route 53, point the site hostname at the `load_balancer_dns` output.

When the target is healthy, open an SSM shell with `aws ssm start-session --target "$(terraform -chdir=terraform output -raw instance_id)"`. Create the first administrator on the instance. The password is read without echo and is passed to the process over stdin.

```bash
read -rsp 'New administrator password (12+ characters): ' delma_password
printf '\n'
printf '%s\n' "$delma_password" | sudo docker exec -i delma node create-admin.mjs owner@example.com 'Factory Administrator'
unset delma_password
```

Visit the Terraform `site_url` output and sign in at `/staff`. For host diagnostics, use `sudo journalctl -u delma.service` over SSM. The `data_volume_id` output identifies the volume to snapshot. For a consistent manual snapshot, stop `delma.service` before initiating the EBS snapshot and restart it after the request has been accepted. The volume has Terraform destruction protection. To restore into a new deployment, set `restore_snapshot_id` before provisioning the new data volume.

## ChatGPT Sites preview

The separate private Sites preview uses Sites authentication and D1. The standalone Node deployment in this repository provides the staff account manager and SQLite service used on AWS.

Hero photography by [Los Muertos Crew on Pexels](https://www.pexels.com/photo/a-person-using-a-sewing-machine-7998337/).


## Manage garment listings

Sign in as an administrator and open Catalog in the staff portal. Use Add garment or Edit garment to change the name, description, image URL, display order, and visibility. The storefront and quote form use the visible listings. Existing quotes retain the garment name captured when they were submitted.
