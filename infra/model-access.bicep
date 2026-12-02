targetScope = 'resourceGroup'

@description('Name of an existing Foundry or Speech account in the deployment scope.')
param accountName string

@description('Object/principal ID of the runtime identity, not its client ID.')
param principalId string

@description('Cognitive Services User for Foundry, or Cognitive Services Speech User for Speech.')
@allowed([
  'a97b65f3-24c7-4388-baec-2e87135dc908'
  'f2dc8367-1007-4938-bd23-fe263f013447'
])
param roleId string

resource account 'Microsoft.CognitiveServices/accounts@2024-10-01' existing = {
  name: accountName
}

resource access 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(account.id, principalId, roleId)
  scope: account
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleId)
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
