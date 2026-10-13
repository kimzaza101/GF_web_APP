param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("protect", "unprotect")]
  [string]$Operation
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Security

$encodedInput = [Console]::In.ReadToEnd().Trim()
if ([string]::IsNullOrWhiteSpace($encodedInput)) {
  throw "Missing key payload."
}

$inputBytes = [Convert]::FromBase64String($encodedInput)
$entropy = [Text.Encoding]::UTF8.GetBytes("GF-Web-App.LocalDatabaseKey.v1")
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser

if ($Operation -eq "protect") {
  $outputBytes = [Security.Cryptography.ProtectedData]::Protect($inputBytes, $entropy, $scope)
} else {
  $outputBytes = [Security.Cryptography.ProtectedData]::Unprotect($inputBytes, $entropy, $scope)
}

[Console]::Out.Write([Convert]::ToBase64String($outputBytes))
