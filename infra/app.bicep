targetScope = 'resourceGroup'

@description('Must match the bootstrapped platform region.')
param location string = 'northeurope'

@description('Must match the bootstrapped application prefix.')
@minLength(3)
@maxLength(20)
param appName string = 'mai-demos'

@description('Exact registry name output by the platform deployment.')
param acrName string

@description('Digest of the already-pushed image, including the sha256: prefix.')
param imageDigest string

@description('Existing Foundry resource root; no credentials.')
param foundryEndpoint string = ''
param imageDeployment string = ''
param thinkingDeployment string = ''
param codeResponsesUrl string = ''
param codeDeployment string = ''

@description('Existing Speech custom-subdomain resource root; no credentials.')
param speechEndpoint string = ''

@allowed([
  'MAI-Voice-2.1'
  'MAI-Voice-2.1-Flash'
])
param voiceModel string = 'MAI-Voice-2.1'

@description('Exact HTTPS launcher origin, without a trailing slash; empty disallows cross-origin framing.')
param kioskOrigin string = ''

@minValue(60)
@maxValue(900)
param idleTimeoutSeconds int = 120

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: acrName
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: '${appName}-env'
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${appName}-identity'
}

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  tags: {
    application: appName
    managedBy: 'Bicep'
  }
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${identity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        allowInsecure: false
        targetPort: 3001
        transport: 'http'
      }
      registries: [
        {
          server: registry.properties.loginServer
          identity: identity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: appName
          image: '${registry.properties.loginServer}/${appName}@${imageDigest}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'HOST', value: '0.0.0.0' }
            { name: 'PORT', value: '3001' }
            { name: 'NODE_ENV', value: 'production' }
            { name: 'TRUST_PROXY_HOPS', value: '1' }
            { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
            { name: 'FOUNDRY_ENDPOINT', value: foundryEndpoint }
            { name: 'MAI_IMAGE_DEPLOYMENT', value: imageDeployment }
            { name: 'MAI_THINKING_DEPLOYMENT', value: thinkingDeployment }
            { name: 'MAI_CODE_RESPONSES_URL', value: codeResponsesUrl }
            { name: 'MAI_CODE_DEPLOYMENT', value: codeDeployment }
            { name: 'SPEECH_ENDPOINT', value: speechEndpoint }
            { name: 'MAI_VOICE_MODEL', value: voiceModel }
            { name: 'KIOSK_ORIGIN', value: kioskOrigin }
            { name: 'IDLE_TIMEOUT_SECONDS', value: string(idleTimeoutSeconds) }
            // ACA cannot host the Docker worker. Never enable local execution here.
            { name: 'ENABLE_CODE_EXECUTION', value: 'false' }
          ]
          probes: [
            {
              type: 'Startup'
              httpGet: { path: '/health/startup', port: 3001 }
              initialDelaySeconds: 5
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 24
            }
            {
              type: 'Liveness'
              httpGet: { path: '/health/live', port: 3001 }
              periodSeconds: 30
              timeoutSeconds: 3
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: { path: '/health/ready', port: 3001 }
              periodSeconds: 10
              timeoutSeconds: 3
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 2
        rules: [
          {
            name: 'http'
            http: {
              metadata: {
                concurrentRequests: '4'
              }
            }
          }
        ]
      }
    }
  }
}

output appUrl string = 'https://${app.properties.configuration.ingress.fqdn}'
output deployedImage string = '${registry.properties.loginServer}/${appName}@${imageDigest}'
