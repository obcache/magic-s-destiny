<?php
declare(strict_types=1);

namespace AstralRift;

final class GoogleVerifier
{
    private const CERTS_URL = 'https://www.googleapis.com/oauth2/v1/certs';

    public function __construct(private readonly string $clientId)
    {
    }

    public function available(): bool
    {
        return $this->clientId !== ''
            && function_exists('openssl_verify')
            && (function_exists('curl_init') || filter_var(ini_get('allow_url_fopen'), FILTER_VALIDATE_BOOL));
    }

    public function verify(string $token): array
    {
        if (!$this->available()) {
            throw new AppException(503, 'Google sign-in is not configured or its PHP extensions are unavailable.');
        }
        if (strlen($token) > 10000) {
            throw new AppException(400, 'Google credential is invalid.');
        }
        $segments = explode('.', $token);
        if (count($segments) !== 3) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        [$encodedHeader, $encodedPayload, $encodedSignature] = $segments;
        $header = $this->decodeSegment($encodedHeader);
        $payload = $this->decodeSegment($encodedPayload);
        $signature = $this->decodeBase64Url($encodedSignature);
        $kid = is_string($header['kid'] ?? null) ? $header['kid'] : '';
        if (($header['alg'] ?? null) !== 'RS256' || $kid === '' || $signature === false) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        $certificates = $this->certificates();
        $certificate = $certificates[$kid] ?? null;
        if (!is_string($certificate)) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        $verified = openssl_verify(
            $encodedHeader . '.' . $encodedPayload,
            $signature,
            $certificate,
            OPENSSL_ALGO_SHA256,
        );
        if ($verified !== 1) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        $now = time();
        $issuer = $payload['iss'] ?? null;
        $audience = $payload['aud'] ?? null;
        $audienceMatches = is_string($audience)
            ? hash_equals($this->clientId, $audience)
            : is_array($audience) && in_array($this->clientId, $audience, true);
        if (!in_array($issuer, ['accounts.google.com', 'https://accounts.google.com'], true)
            || !$audienceMatches
            || !is_numeric($payload['exp'] ?? null)
            || (int) $payload['exp'] <= $now
            || (isset($payload['iat']) && (int) $payload['iat'] > $now + 300)) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        return $payload;
    }

    private function certificates(): array
    {
        $cachePath = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . 'astral-rift-google-certs.json';
        if (is_file($cachePath) && filemtime($cachePath) !== false && filemtime($cachePath) > time() - 3600) {
            $cached = json_decode((string) file_get_contents($cachePath), true);
            if (is_array($cached) && $cached !== []) {
                return $cached;
            }
        }
        $json = $this->fetch(self::CERTS_URL);
        $certificates = json_decode($json, true);
        if (!is_array($certificates) || $certificates === []) {
            throw new AppException(503, 'Google verification keys are temporarily unavailable.');
        }
        @file_put_contents($cachePath, $json, LOCK_EX);
        return $certificates;
    }

    private function fetch(string $url): string
    {
        if (function_exists('curl_init')) {
            $handle = curl_init($url);
            if ($handle === false) {
                throw new AppException(503, 'Google verification keys are temporarily unavailable.');
            }
            curl_setopt_array($handle, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT => 10,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
                CURLOPT_USERAGENT => 'Astral-Rift/1.0',
            ]);
            $body = curl_exec($handle);
            $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
            curl_close($handle);
            if (!is_string($body) || $status !== 200) {
                throw new AppException(503, 'Google verification keys are temporarily unavailable.');
            }
            return $body;
        }
        $context = stream_context_create([
            'http' => ['timeout' => 10, 'ignore_errors' => true, 'header' => "User-Agent: Astral-Rift/1.0\r\n"],
            'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
        ]);
        $body = @file_get_contents($url, false, $context);
        if (!is_string($body)) {
            throw new AppException(503, 'Google verification keys are temporarily unavailable.');
        }
        return $body;
    }

    private function decodeSegment(string $value): array
    {
        $decoded = $this->decodeBase64Url($value);
        $json = $decoded === false ? null : json_decode($decoded, true);
        if (!is_array($json)) {
            throw new AppException(401, 'Google sign-in could not be verified.');
        }
        return $json;
    }

    private function decodeBase64Url(string $value): string|false
    {
        $padding = (4 - strlen($value) % 4) % 4;
        return base64_decode(strtr($value . str_repeat('=', $padding), '-_', '+/'), true);
    }
}
