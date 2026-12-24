<?php

namespace Tests\Concerns;

use App\Models\Addon;
use App\Models\Branch;
use App\Models\CashRegister;
use App\Models\Category;
use App\Models\ExpenseCategory;
use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\User;
use App\Models\VariationGroup;
use App\Models\VariationOption;
use App\Models\Voucher;
use Illuminate\Support\Facades\Hash;

trait SeedsPosFixtures
{
    protected Branch $branch1;
    protected Branch $branch2;
    protected User $superOwner;
    protected User $ownerB1;
    protected User $ownerB2;
    protected User $cashierB1;
    protected Category $catBurger;
    protected RawMaterial $bunB1;
    protected RawMaterial $beefB1;
    protected RawMaterial $cheeseB1;
    protected RawMaterial $bunB2;
    protected RawMaterial $beefB2;
    protected RawMaterial $cheeseB2;
    protected Product $burgerB1;
    protected Product $burgerB2;
    protected Product $sodaB1;
    protected VariationGroup $spicyGroup;
    protected VariationOption $noSpicyOpt;
    protected VariationGroup $cheeseGroup;
    protected VariationOption $noCheeseOpt;
    protected Addon $extraCheeseAddon;
    protected ExpenseCategory $catOps;
    protected ExpenseCategory $catRestock;
    protected CashRegister $shiftB1;
    protected CashRegister $shiftB2;

    protected function seedPosFixtures(): void
    {
        $this->branch1 = Branch::firstOrCreate(
            ['code' => 'CNS'],
            [
                'name' => 'Centra Niaga Square',
                'address' => 'Centra Niaga Square',
                'city' => 'Cikarang Utara, Kab Bekasi',
                'receipt_header' => 'Street Smash Burger',
                'receipt_footer' => 'Follow & Tag Us',
                'receipt_instagram' => '@glaezeburger',
                'receipt_tiktok' => '@glaezeburger',
                'is_active' => true,
            ]
        );

        $this->branch2 = Branch::firstOrCreate(
            ['code' => 'PSG'],
            [
                'name' => 'Pasir Gombong',
                'address' => 'Jl. Raya Industri No. 20',
                'city' => 'Cikarang Utara',
                'phone' => '08889317261',
                'receipt_header' => 'Street Smash Burger',
                'receipt_footer' => 'Follow & Tag Us',
                'receipt_instagram' => '@glaezeburger',
                'receipt_tiktok' => '@glaezeburger',
                'is_active' => true,
            ]
        );

        $this->superOwner = User::create([
            'name' => 'Super Owner',
            'email' => 'super@glaeze.test',
            'password' => Hash::make('password123'),
            'role' => 'super_owner',
            'branch_id' => $this->branch1->id,
            'status' => true,
        ]);

        $this->ownerB1 = User::create([
            'name' => 'Owner CNS',
            'email' => 'owner1@glaeze.test',
            'password' => Hash::make('password123'),
            'role' => 'owner',
            'branch_id' => $this->branch1->id,
            'status' => true,
        ]);

        $this->ownerB2 = User::create([
            'name' => 'Owner PSG',
            'email' => 'owner2@glaeze.test',
            'password' => Hash::make('password123'),
            'role' => 'owner',
            'branch_id' => $this->branch2->id,
            'status' => true,
        ]);

        $this->cashierB1 = User::create([
            'name' => 'Cashier CNS',
            'email' => 'cashier1@glaeze.test',
            'password' => Hash::make('password123'),
            'role' => 'cashier',
            'branch_id' => $this->branch1->id,
            'status' => true,
        ]);

        $this->catBurger = Category::create(['name' => 'Burger', 'slug' => 'burger']);
        $catDrink = Category::create(['name' => 'Drink', 'slug' => 'drink']);

        $this->bunB1 = RawMaterial::create(['branch_id' => $this->branch1->id, 'name' => 'Bun Burger', 'sku' => 'RW-01', 'unit' => 'pcs', 'stock' => 50, 'low_stock_threshold' => 5, 'cost_per_unit' => 1500]);
        $this->beefB1 = RawMaterial::create(['branch_id' => $this->branch1->id, 'name' => 'Daging Giling 80g', 'sku' => 'RW-02', 'unit' => 'pcs', 'stock' => 50, 'low_stock_threshold' => 5, 'cost_per_unit' => 5000]);
        $this->cheeseB1 = RawMaterial::create(['branch_id' => $this->branch1->id, 'name' => 'Keju Slice', 'sku' => 'RW-03', 'unit' => 'pcs', 'stock' => 50, 'low_stock_threshold' => 5, 'cost_per_unit' => 1500]);

        $this->bunB2 = RawMaterial::create(['branch_id' => $this->branch2->id, 'name' => 'Bun Burger', 'sku' => 'RW-01', 'unit' => 'pcs', 'stock' => 30, 'low_stock_threshold' => 5, 'cost_per_unit' => 1500]);
        $this->beefB2 = RawMaterial::create(['branch_id' => $this->branch2->id, 'name' => 'Daging Giling 80g', 'sku' => 'RW-02', 'unit' => 'pcs', 'stock' => 30, 'low_stock_threshold' => 5, 'cost_per_unit' => 6500]);
        $this->cheeseB2 = RawMaterial::create(['branch_id' => $this->branch2->id, 'name' => 'Keju Slice', 'sku' => 'RW-03', 'unit' => 'pcs', 'stock' => 30, 'low_stock_threshold' => 5, 'cost_per_unit' => 1500]);

        $this->burgerB1 = Product::create([
            'branch_id' => $this->branch1->id, 'category_id' => $this->catBurger->id,
            'name' => 'THE ORIGINAL GLAEZE', 'sku' => 'B-01', 'cost_price' => 8000, 'selling_price' => 25000,
            'stock' => 0, 'is_recipe_based' => true, 'is_active' => true,
        ]);
        $this->burgerB1->rawMaterials()->sync([
            $this->bunB1->id => ['quantity' => 1],
            $this->beefB1->id => ['quantity' => 1],
            $this->cheeseB1->id => ['quantity' => 1],
        ]);

        $this->burgerB2 = Product::create([
            'branch_id' => $this->branch2->id, 'category_id' => $this->catBurger->id,
            'name' => 'THE ORIGINAL GLAEZE', 'sku' => 'B-01', 'cost_price' => 9500, 'selling_price' => 25000,
            'stock' => 0, 'is_recipe_based' => true, 'is_active' => true,
        ]);
        $this->burgerB2->rawMaterials()->sync([
            $this->bunB2->id => ['quantity' => 1],
            $this->beefB2->id => ['quantity' => 1],
            $this->cheeseB2->id => ['quantity' => 1],
        ]);

        $this->sodaB1 = Product::create([
            'branch_id' => $this->branch1->id, 'category_id' => $catDrink->id,
            'name' => 'SODA KALENG', 'sku' => 'D-01', 'cost_price' => 6000, 'selling_price' => 10000,
            'stock' => 10, 'is_recipe_based' => false, 'is_active' => true,
        ]);

        $this->spicyGroup = VariationGroup::create(['name' => 'Spicy Level', 'type' => 'single', 'is_required' => true]);
        $this->noSpicyOpt = $this->spicyGroup->options()->create(['name' => 'No Spicy', 'short_name' => 'No Spicy', 'price_modifier' => 0, 'cost_modifier' => 0, 'is_default' => true, 'is_active' => true]);

        $this->cheeseGroup = VariationGroup::create(['name' => 'Cheese', 'type' => 'single', 'is_required' => false]);
        $this->noCheeseOpt = $this->cheeseGroup->options()->create(['name' => 'No Cheese', 'short_name' => 'No Cheese', 'price_modifier' => -2000, 'cost_modifier' => 2000, 'is_default' => false, 'is_active' => true]);
        $this->noCheeseOpt->excludedIngredients()->attach($this->cheeseB1->id, ['action' => 'exclude']);

        $this->burgerB1->variationGroups()->sync([$this->spicyGroup->id => ['sort_order' => 0], $this->cheeseGroup->id => ['sort_order' => 1]]);
        $this->burgerB2->variationGroups()->sync([$this->spicyGroup->id => ['sort_order' => 0], $this->cheeseGroup->id => ['sort_order' => 1]]);

        $this->extraCheeseAddon = Addon::create(['name' => 'Extra cheese', 'selling_price' => 3000, 'cost_price' => 1500, 'is_active' => true]);
        $this->extraCheeseAddon->rawMaterials()->sync([$this->cheeseB1->id => ['quantity' => 1]]);

        $this->burgerB1->addons()->sync([$this->extraCheeseAddon->id => ['sort_order' => 0]]);
        $this->burgerB2->addons()->sync([$this->extraCheeseAddon->id => ['sort_order' => 0]]);

        $this->catRestock = ExpenseCategory::create(['name' => 'Restock Bahan Baku', 'icon' => 'box', 'is_restock' => true]);
        $this->catOps = ExpenseCategory::create(['name' => 'Listrik & Air', 'icon' => 'bolt', 'is_restock' => false]);

        $this->shiftB1 = CashRegister::create([
            'branch_id' => $this->branch1->id, 'user_id' => $this->ownerB1->id,
            'opening_balance' => 100000, 'status' => 'open', 'opened_at' => now(),
        ]);
        $this->shiftB2 = CashRegister::create([
            'branch_id' => $this->branch2->id, 'user_id' => $this->ownerB2->id,
            'opening_balance' => 100000, 'status' => 'open', 'opened_at' => now(),
        ]);
    }
}
