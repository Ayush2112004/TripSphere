variable "resource_group" {
  description = "Resource group name"
  type        = string
}

variable "resource_group_location" {
  description = "location"
  type        = string
}

variable "network_location" {
  description = "network location"
  type        = string
}

variable "vnet_name" {
  description = "name of vnet"
  type        = string
}

variable "vnet_address_space" {
  description = "address space"
  type        = list(string)
}

variable "ssh_source_address" {
  description = "source address"
  type        = string
}

variable "project_name" {
  description = "TripSphere"
  type        = string
}

variable "environment" {
  description = "Deployment environment"
  type        = string
  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be dev, staging, or prod."
  }
}