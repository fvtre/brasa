param(
    [uri]$BaseUrl = 'http://localhost:3000'
)

$checks = @(
    @{ Method = 'GET'; Path = '/'; Status = '200' }
    @{ Method = 'GET'; Path = '/login'; Status = '200' }
    @{ Method = 'GET'; Path = '/registro'; Status = '200' }
    @{ Method = 'GET'; Path = '/proveedores'; Status = '200' }
    @{ Method = 'GET'; Path = '/cliente/dashboard'; Status = '307'; Redirect = '/login' }
    @{ Method = 'GET'; Path = '/prestador/dashboard'; Status = '307'; Redirect = '/login' }
    @{ Method = 'GET'; Path = '/admin/dashboard'; Status = '307'; Redirect = '/login' }
    @{ Method = 'GET'; Path = '/admin/reservas'; Status = '307'; Redirect = '/login' }
    @{ Method = 'GET'; Path = '/admin/auditoria'; Status = '307'; Redirect = '/login' }
    @{ Method = 'GET'; Path = '/api/auth/me'; Status = '401' }
    @{ Method = 'POST'; Path = '/api/admin/export'; Status = '401' }
)

$passed = 0
$origin = $BaseUrl.GetLeftPart([UriPartial]::Authority)
foreach ($check in $checks) {
    $url = [uri]::new($BaseUrl, $check.Path)
    $response = curl.exe -q -sS --max-time 15 --output NUL --request $check.Method --header "Origin: $origin" --write-out '%{http_code} %{redirect_url}' $url.AbsoluteUri
    $curlExit = $LASTEXITCODE
    $status, $location = "$response" -split ' ', 2
    $expectedLocation = if ($check.Redirect) { [uri]::new($BaseUrl, $check.Redirect).AbsoluteUri } else { '' }
    $outcome = 'FALLIDO'
    if ($curlExit -ne 0) {
        $outcome = 'BLOQUEADO'
    } elseif ($status -eq $check.Status -and "$location".Trim() -eq $expectedLocation) {
        $outcome = 'APROBADO'
        $passed++
    }
    "$outcome | $($check.Method) $($check.Path) | esperado: $($check.Status) $expectedLocation | real: $response | curl: $curlExit"
}

"Resultado: $passed/$($checks.Count) comprobaciones aprobadas."
if ($passed -ne $checks.Count) { exit 1 }
