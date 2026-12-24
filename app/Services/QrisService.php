<?php

namespace App\Services;

use App\Models\Transaction;
use App\Services\Payments\PaymentProviderInterface;
use RuntimeException;

class QrisService implements PaymentProviderInterface
{
    public function __construct(private readonly SettingService $settings)
    {
    }

    public function providerCode(): string
    {
        return 'static_qris';
    }

    /**
     * Generate QRIS charge directly from persisted Transaction::total_amount (never free client input).
     */
    public function createCharge(Transaction $transaction): array
    {
        $amount = (float) $transaction->total_amount;
        if ($amount <= 0) {
            throw new RuntimeException('Nominal transaksi tidak valid untuk QRIS.');
        }

        $qrisString = $this->generateDynamicQris($amount, (int) $transaction->branch_id);
        $expiryMinutes = (int) $this->settings->get('qris_expiry_minutes', 15, (int) $transaction->branch_id);
        $expiresAt = now()->addMinutes(max(1, $expiryMinutes));

        $transaction->update([
            'payment_provider' => $this->providerCode(),
            'payment_expires_at' => $expiresAt,
        ]);

        return [
            'provider' => $this->providerCode(),
            'qris_string' => $qrisString,
            'amount' => $amount,
            'expires_at' => $expiresAt->toIso8601String(),
        ];
    }

    /**
     * Generate dynamic QRIS string with specific amount by recalculating CRC16-CCITT (EMVCo).
     */
    public function generateDynamicQris(float $amount, ?int $branchId = null): string
    {
        $rawPayload = $this->settings->get('qris_static_payload', null, $branchId)
            ?? config('services.qris.static_payload');

        $payload = trim((string) $rawPayload);

        if ($payload === '') {
            throw new RuntimeException('Static QRIS payload is not configured.');
        }

        if (strlen($payload) < 20 || !preg_match('/6304[0-9A-Fa-f]{4}$/', $payload)) {
            throw new RuntimeException('Format Static QRIS payload tidak valid (CRC tag 6304 tidak ditemukan).');
        }

        // Verify original CRC16 integrity
        $payloadToCheck = substr($payload, 0, -4);
        $originalCrc = strtoupper(substr($payload, -4));
        if (self::calculateCrc16($payloadToCheck) !== $originalCrc) {
            throw new RuntimeException('Checksum CRC16 pada Static QRIS payload tidak valid.');
        }

        // 1. Remove old CRC (last 8 chars: 6304 + 4 hex chars)
        $payloadWithoutCrc = substr($payload, 0, -8);

        // 2. Parse TLV (Tag-Length-Value)
        $tags = [];
        $index = 0;
        $length = strlen($payloadWithoutCrc);
        while ($index < $length) {
            if ($index + 4 > $length) {
                throw new RuntimeException('Struktur TLV QRIS tidak valid.');
            }
            $tagId = substr($payloadWithoutCrc, $index, 2);
            $tagLen = (int) substr($payloadWithoutCrc, $index + 2, 2);
            $tagVal = substr($payloadWithoutCrc, $index + 4, $tagLen);
            $tags[$tagId] = $tagVal;
            $index += 4 + $tagLen;
        }

        // 3. Switch Point of Initiation Method (Tag 01) Static (11) -> Dynamic (12)
        if (isset($tags['01']) && $tags['01'] === '11') {
            $tags['01'] = '12';
        }

        // 4. Set IDR amount (Tag 54)
        $tags['54'] = (string) intval(round($amount));

        // 5. Reconstruct EMVCo string in deterministic string tag order
        ksort($tags, SORT_STRING);
        $reconstructedPayload = '';
        foreach ($tags as $id => $val) {
            $len = str_pad((string) strlen($val), 2, '0', STR_PAD_LEFT);
            $reconstructedPayload .= $id . $len . $val;
        }

        // 6. Append CRC16-CCITT placeholder and compute checksum
        $payloadToHash = $reconstructedPayload . '6304';

        return $payloadToHash . self::calculateCrc16($payloadToHash);
    }

    /**
     * Webhook stub for future automated payment gateway (Midtrans/Xendit/Duitku).
     */
    public function verifyWebhook(array $payload, array $headers): array
    {
        return [
            'supported' => false,
            'message' => 'Static QRIS tidak mendukung webhook otomatis. Gunakan provider Midtrans/Xendit/Duitku.',
        ];
    }

    /**
     * Calculate CRC16-CCITT for QRIS (Polynomial 0x1021, Initial Value 0xFFFF).
     */
    public static function calculateCrc16(string $str): string
    {
        $crc = 0xFFFF;
        $polynomial = 0x1021;

        for ($i = 0, $len = strlen($str); $i < $len; $i++) {
            $b = ord($str[$i]);
            for ($j = 0; $j < 8; $j++) {
                $bit = (($b >> (7 - $j) & 1) == 1);
                $c15 = (($crc >> 15 & 1) == 1);
                $crc <<= 1;
                if ($c15 ^ $bit) {
                    $crc ^= $polynomial;
                }
            }
        }

        $crc &= 0xFFFF;

        return strtoupper(str_pad(dechex($crc), 4, '0', STR_PAD_LEFT));
    }
}
