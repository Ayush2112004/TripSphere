moved {
  from = azurerm_network_security_rule.allow_ssh
  to   = azurerm_network_security_rule.rules["ssh"]
}

moved {
  from = azurerm_network_security_rule.allow_http
  to   = azurerm_network_security_rule.rules["http"]
}

moved {
  from = azurerm_network_security_rule.allow_https
  to   = azurerm_network_security_rule.rules["https"]
}
