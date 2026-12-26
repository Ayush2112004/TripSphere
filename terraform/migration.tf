resource "azurerm_public_ip" "tripsphere_ip_v2" {
  name                = "tripsphere-machine-ip-v2"
  resource_group_name = azurerm_resource_group.tripsphere.name
  location            = var.network_location
  allocation_method   = "Static"
  sku                 = "Standard"
  sku_tier            = "Regional"
  ip_version          = "IPv4"
  zones               = ["1", "2", "3"]
  domain_name_label   = "tripsphere"

  tags = local.common_tags
}
resource "azurerm_network_interface" "tripsphere_nic_v2" {
  name                = "tripsphere-machine-nic-v2"
  location            = var.network_location
  resource_group_name = azurerm_resource_group.tripsphere.name

  accelerated_networking_enabled = false
  ip_forwarding_enabled          = false

  ip_configuration {
    name                          = "ipconfig1"
    subnet_id                     = azurerm_subnet.tripsphere_subnet.id
    private_ip_address_allocation = "Dynamic"
    private_ip_address_version    = "IPv4"
    public_ip_address_id          = azurerm_public_ip.tripsphere_ip_v2.id
    primary                       = true
  }

  tags = local.common_tags
}
resource "azurerm_network_interface_security_group_association" "tripsphere_nic_nsg_v2" {
  network_interface_id      = azurerm_network_interface.tripsphere_nic_v2.id
  network_security_group_id = azurerm_network_security_group.tripsphere_nsg.id
}
resource "azurerm_linux_virtual_machine" "tripsphere_vm_v2" {
  name                = "tripsphere-machine-v2"
  resource_group_name = azurerm_resource_group.tripsphere.name
  location            = var.network_location
  size                = "Standard_B2as_v2"
  zone                = "2"

  admin_username                  = "azureuser"
  computer_name                   = "tripsphere-machine-v2"
  disable_password_authentication = true

  network_interface_ids = [
    azurerm_network_interface.tripsphere_nic_v2.id
  ]

  admin_ssh_key {
    username   = "azureuser"
    public_key = trimspace(file("${path.module}/tripsphere-v2.pub"))
  }

  os_disk {
    name                 = "tripsphere-machine-osdisk-v2"
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
    disk_size_gb         = 30
  }
  lifecycle {
    prevent_destroy = true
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

  boot_diagnostics {}

  tags = local.common_tags

  depends_on = [
    azurerm_network_interface_security_group_association.tripsphere_nic_nsg_v2
  ]
}
