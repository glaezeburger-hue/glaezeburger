<?php

namespace Tests\Unit;

use App\Services\HppCalculationService;
use App\Services\QrisService;
use App\Services\SettingService;
use PHPUnit\Framework\TestCase;

class HppAndQrisUnitTest extends TestCase
{
    public function test_weighted_average_cost_calculation(): void
    {
        $settings = $this->createMock(SettingService::class);
        $settings->method('get')->willReturn('weighted_average');

        $hpp = new HppCalculationService($settings);

        // 10 @ 5000 + 10 @ 7000 = 6000
        $this->assertSame(6000.0, $hpp->calculateRestockUnitCost(10, 5000, 10, 7000, 1));
        // Zero starting stock falls back to incoming unit cost
        $this->assertSame(6500.0, $hpp->calculateRestockUnitCost(0, 5000, 5, 6500, 1));
        // Negative starting stock falls back to incoming unit cost
        $this->assertSame(7200.0, $hpp->calculateRestockUnitCost(-2, 4000, 10, 7200, 1));
    }

    public function test_latest_cost_mode_uses_incoming_price(): void
    {
        $settings = $this->createMock(SettingService::class);
        $settings->method('get')->willReturn('latest');

        $hpp = new HppCalculationService($settings);

        $this->assertSame(8000.0, $hpp->calculateRestockUnitCost(100, 5000, 10, 8000, 1));
    }

    public function test_qris_crc16_ccitt_is_deterministic_and_4_hex_chars(): void
    {
        $payload = '0002010102115204581253033605802ID5913GLAEZE BURGER6006BEKASI6304';
        $crc = QrisService::calculateCrc16($payload);

        $this->assertMatchesRegularExpression('/^[0-9A-F]{4}$/', $crc);
        $this->assertSame($crc, QrisService::calculateCrc16($payload));
    }

    public function test_qris_rejects_invalid_static_payload(): void
    {
        $settings = $this->createMock(SettingService::class);
        $settings->method('get')->willReturn('INVALID_PAYLOAD');

        $qris = new QrisService($settings);

        $this->expectException(\RuntimeException::class);
        $qris->generateDynamicQris(25000);
    }
}
