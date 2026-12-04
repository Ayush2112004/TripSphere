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

resource "azurerm_public_ip" "tripsphere_ip" {
  name                = "tripsphere-machine-ip"
  resource_group_name = azurerm_resource_group.tripsphere.name
  location            = var.network_location
  allocation_method   = "Static"
  sku                 = "Standard"
  sku_tier            = "Regional"
  ip_version          = "IPv4"
  zones               = ["1"]
}

resource "azurerm_network_interface" "tripsphere_nic" {
  name                = "tripsphere-machine316"
  location            = var.network_location
  resource_group_name = azurerm_resource_group.tripsphere.name

  accelerated_networking_enabled = false
  ip_forwarding_enabled          = false

  ip_configuration {
    name                          = "ipconfig1"
    subnet_id                     = azurerm_subnet.tripsphere_subnet.id
    private_ip_address_allocation = "Dynamic"
    private_ip_address_version    = "IPv4"
    public_ip_address_id          = azurerm_public_ip.tripsphere_ip.id
    primary                       = true
  }
}

resource "azurerm_network_interface_security_group_association" "tripsphere_nic_nsg" {
  network_interface_id      = azurerm_network_interface.tripsphere_nic.id
  network_security_group_id = azurerm_network_security_group.tripsphere_nsg.id
}

resource "azurerm_linux_virtual_machine" "tripsphere_vm" {
  name                = "tripsphere-machine"
  resource_group_name = azurerm_resource_group.tripsphere.name
  location            = var.network_location
  size                = "Standard_B2als_v2"
  zone                = "1"

  admin_username                  = "azureuser"
  computer_name                   = "tripsphere-machine"
  disable_password_authentication = true

  network_interface_ids = [
    azurerm_network_interface.tripsphere_nic.id
  ]

  admin_ssh_key {
    username   = "azureuser"
    public_key = trimspace(file("${path.module}/tripsphere.pub"))
  }

  os_disk {
    name                 = "tripsphere-machine_OsDisk_1_4b34ea3c5de54820b8937670a6d2eb3c"
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
    disk_size_gb         = 30
  }

  source_image_reference {
    publisher = "canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  secure_boot_enabled = true
  vtpm_enabled        = true

  provision_vm_agent         = true
  allow_extension_operations = true
  patch_mode                 = "ImageDefault"
  patch_assessment_mode      = "ImageDefault"

  additional_capabilities {
    hibernation_enabled = false
    ultra_ssd_enabled   = false
  }

  boot_diagnostics {}

  lifecycle {
    prevent_destroy = true
  }
}