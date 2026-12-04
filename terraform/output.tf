output "resource_group_name" {
  description = "Name of the Azure resource group"
  value       = azurerm_resource_group.tripsphere.name
}

output "vnet_id" {
  description = "ID of the virtual network"
  value       = azurerm_virtual_network.tripsphere_vnet.id
}

output "subnet_id" {
  description = "ID of the subnet"
  value       = azurerm_subnet.tripsphere_subnet.id
}

output "storage_account_id" {
  description = "storage account id"
  value       = data.azurerm_storage_account.terraform_backend.id
}

output "nsg_id" {
  description = "ID of the network security group"
  value       = azurerm_network_security_group.tripsphere_nsg.id
}