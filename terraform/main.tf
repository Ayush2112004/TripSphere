resource "azurerm_resource_group" "tripsphere" {
  name     = var.resource_group
  location = var.resource_group_location
  tags     = local.common_tags
}

resource "azurerm_virtual_network" "tripsphere_vnet" {
  name                = var.vnet_name
  location            = var.network_location
  resource_group_name = azurerm_resource_group.tripsphere.name
  address_space       = var.vnet_address_space
}

resource "azurerm_subnet" "tripsphere_subnet" {
  name                 = "snet-malaysiawest-1"
  resource_group_name  = azurerm_resource_group.tripsphere.name
  virtual_network_name = var.vnet_name
  address_prefixes     = ["172.16.0.0/24"]
}

resource "azurerm_network_security_group" "tripsphere_nsg" {
  name                = "tripsphere-machine-nsg"
  location            = var.network_location
  resource_group_name = var.resource_group
}

resource "azurerm_network_security_rule" "rules" {
  for_each = local.security_rules

  name                        = each.value.name
  priority                    = each.value.priority
  direction                   = "Inbound"
  access                      = "Allow"
  protocol                    = "Tcp"
  source_port_range           = "*"
  destination_port_range      = each.value.port
  source_address_prefix       = each.value.source
  destination_address_prefix  = "*"
  resource_group_name         = azurerm_resource_group.tripsphere.name
  network_security_group_name = azurerm_network_security_group.tripsphere_nsg.name
}




