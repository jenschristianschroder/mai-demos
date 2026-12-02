targetScope = 'resourceGroup'

@description('Dedicated Foundry account and custom subdomain. Never use an existing shared account here.')
@minLength(2)
@maxLength(64)
param accountName string = 'hub-demo-mai-foundry'

@description('Model-serving region, independent of the North Europe hosting region.')
param location string = 'westeurope'

@description('MAI-Image-2.7 GlobalStandard capacity units. Zero omits creation; incremental deployment does not delete existing deployments.')
@minValue(0)
param imageCapacity int = 1

@description('MAI-Thinking-1 GlobalStandard capacity units. Zero omits creation.')
@minValue(0)
param thinkingCapacity int = 10

resource account 'Microsoft.CognitiveServices/accounts@2025-06-01' = {
  name: accountName
  location: location
  kind: 'AIServices'
  sku: {
    name: 'S0'
  }
  tags: {
    application: 'mai-demos'
    managedBy: 'Bicep'
    purpose: 'Dedicated Innovation Hub MAI demo'
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    customSubDomainName: accountName
    disableLocalAuth: true
    allowProjectManagement: true
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      defaultAction: 'Allow'
      ipRules: []
      virtualNetworkRules: []
    }
  }
}

resource thinking 'Microsoft.CognitiveServices/accounts/deployments@2025-06-01' = if (thinkingCapacity > 0) {
  parent: account
  name: 'MAI-Thinking-1'
  sku: {
    name: 'GlobalStandard'
    capacity: thinkingCapacity
  }
  properties: {
    model: {
      format: 'Microsoft'
      name: 'MAI-Thinking-1'
      version: '2026-06-01'
    }
  }
}

resource image 'Microsoft.CognitiveServices/accounts/deployments@2025-06-01' = if (imageCapacity > 0) {
  parent: account
  name: 'MAI-Image-2.7'
  sku: {
    name: 'GlobalStandard'
    capacity: imageCapacity
  }
  properties: {
    model: {
      format: 'Microsoft'
      name: 'MAI-Image-2.7'
      version: '2026-11-02'
    }
  }
  dependsOn: [
    thinking
  ]
}

output resourceId string = account.id
output foundryEndpoint string = 'https://${account.name}.services.ai.azure.com'
output speechEndpoint string = 'https://${account.name}.cognitiveservices.azure.com'
output imageDeployment string = imageCapacity > 0 ? image.name : ''
output thinkingDeployment string = thinkingCapacity > 0 ? thinking.name : ''
