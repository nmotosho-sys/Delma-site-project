variable "region" {
  description = "AWS region for resources and the ACM certificate."
  type        = string
  default     = "eu-west-2"
  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+)+-[0-9]+$", var.region))
    error_message = "Use a valid AWS region name."
  }
}
variable "name" {
  description = "Resource name prefix."
  type        = string
  default     = "delma-garment"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,23}$", var.name)) && !endswith(var.name, "-")
    error_message = "Use a lowercase resource prefix of up to 24 characters."
  }
}
variable "domain" {
  description = "Public hostname covered by the ACM certificate."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.domain))
    error_message = "Use a lowercase DNS hostname without a scheme or path."
  }
}
variable "certificate_arn" {
  description = "ARN of an issued ACM certificate for the hostname in this region."
  type        = string
}
variable "zone_id" {
  description = "Route 53 public zone ID. Leave null to manage DNS externally."
  type        = string
  default     = null
}
variable "image_digest" {
  description = "Digest of the linux/amd64 release image in the ECR repository."
  type        = string
  validation {
    condition     = can(regex("^sha256:[a-f0-9]{64}$", var.image_digest))
    error_message = "Use a SHA-256 image digest."
  }
}
variable "instance_type" {
  description = "Nitro-based x86_64 EC2 type."
  type        = string
  default     = "t3.small"
}
variable "data_gib" {
  description = "Size of the persistent SQLite data volume in GiB."
  type        = number
  default     = 16
}
variable "restore_snapshot_id" {
  description = "Optional EBS snapshot ID used only when provisioning a data volume."
  type        = string
  default     = null
}

