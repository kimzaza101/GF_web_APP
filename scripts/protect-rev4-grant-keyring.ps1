param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("protect", "unprotect")]
  [string]$Operation
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Security

$encodedInput = [Console]::In.ReadToEnd().Trim()
if ([string]::IsNullOrWhiteSpace($encodedInput)) {
  throw "Missing grant keyring payload."
}

$inputBytes = [Convert]::FromBase64String($encodedInput)
$entropy = [Text.Encoding]::UTF8.GetBytes("GF-Web-App.Rev4RunGrantKeyring.v1")
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser

if ($Operation -eq "protect") {
  $outputBytes = [Security.Cryptography.ProtectedData]::Protect($inputBytes, $entropy, $scope)
} else {
  $outputBytes = [Security.Cryptography.ProtectedData]::Unprotect($inputBytes, $entropy, $scope)
}

[Console]::Out.Write([Convert]::ToBase64String($outputBytes))
