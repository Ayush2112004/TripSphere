locals {
  common_tags = {
    Project     = var.project_name
    Environment = var.environment
    ManagedBy   = "Terraform"
  }

  security_rules = {

    ssh = {
      name     = "default-allow-ssh"
      port     = "22"
      priority = 1000
      source   = var.ssh_source_address
    }

    http = {
      name     = "allow-http"
      port     = "80"
      priority = 1100
      source   = "*"
    }

    https = {
      name     = "allow-https"
      port     = "443"
      priority = 1110
      source   = "*"
    }
  }
}
