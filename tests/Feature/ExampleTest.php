<?php

namespace Tests\Feature;

// use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ExampleTest extends TestCase
{
    /**
     * A basic test example.
     */
    public function test_the_application_redirects_root_to_new_spa(): void
    {
        $response = $this->get('/');

        $response->assertRedirect('/pos');
    }

    public function test_legacy_app_prefix_redirects_to_clean_root_urls(): void
    {
        $this->get('/app')->assertRedirect('/pos');
        $this->get('/app/pos')->assertRedirect('/pos');
        $this->get('/app/login')->assertRedirect('/login');
        $this->get('/app/products?tab=materials')->assertRedirect('/products?tab=materials');
    }

    public function test_primary_spa_routes_return_ok(): void
    {
        foreach (['/pos', '/kds', '/orders', '/shift', '/products', '/reports', '/settings'] as $path) {
            $this->get($path)->assertStatus(200);
        }
    }
}
