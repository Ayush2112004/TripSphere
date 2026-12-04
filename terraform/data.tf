data "azurerm_storage_account" "terraform_backend" {
  name                = "tripsphere"
  resource_group_name = azurerm_resource_group.tripsphere.name
}