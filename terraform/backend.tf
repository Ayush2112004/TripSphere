terraform {
  backend "azurerm" {
    resource_group_name  = "rg-tripsphere-dev"
    storage_account_name = "tripsphere"
    container_name       = "terraform-state"
    key                  = "terraform.tfstate"
    use_cli              = true
    use_azuread_auth     = true
  }
}