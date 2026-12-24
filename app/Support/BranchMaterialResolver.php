<?php

namespace App\Support;

use App\Models\RawMaterial;
use RuntimeException;

class BranchMaterialResolver
{
    /**
     * Resolve a raw material reference (which may come from a global Add-on or VariationOption)
     * into the corresponding non-deleted RawMaterial record belonging to the target branch by SKU.
     *
     * @throws RuntimeException When the matching SKU does not exist in the target branch.
     */
    public static function resolve(
        RawMaterial $templateMaterial,
        int $targetBranchId,
        bool $lockForUpdate = false,
        bool $withTrashed = false
    ): RawMaterial {
        // Fast path: already belongs to the target branch and matches soft-delete requirement
        if (
            (int) $templateMaterial->branch_id === $targetBranchId
            && ($withTrashed || !$templateMaterial->trashed())
        ) {
            if (!$lockForUpdate) {
                return $templateMaterial;
            }

            $query = RawMaterial::withoutGlobalScopes()->whereKey($templateMaterial->id);
            if ($withTrashed) {
                $query->withTrashed();
            }
            $locked = $query->lockForUpdate()->first();
            if ($locked) {
                return $locked;
            }
        }

        $query = RawMaterial::withoutGlobalScopes()
            ->where('branch_id', $targetBranchId)
            ->where('sku', $templateMaterial->sku);

        if ($withTrashed) {
            $query->withTrashed();
        } else {
            $query->whereNull('deleted_at');
        }

        if ($lockForUpdate) {
            $query->lockForUpdate();
        }

        $resolved = $query->first();

        if (!$resolved) {
            throw new RuntimeException(
                "Bahan baku '{$templateMaterial->name}' (SKU: {$templateMaterial->sku}) belum terdaftar di cabang ini. Harap tambahkan bahan baku tersebut terlebih dahulu."
            );
        }

        return $resolved;
    }

    /**
     * Resolve a list of excluded raw material IDs (which may reference branch 1 IDs)
     * into the corresponding raw material IDs inside the target branch using SKU matching.
     *
     * @param  array<int, int|string>  $excludedIds
     * @return array<int, int>
     */
    public static function resolveExcludedIds(array $excludedIds, int $targetBranchId): array
    {
        if (empty($excludedIds)) {
            return [];
        }

        $templates = RawMaterial::withoutGlobalScopes()
            ->withTrashed()
            ->whereIn('id', array_unique(array_map('intval', $excludedIds)))
            ->get(['id', 'branch_id', 'sku']);

        if ($templates->isEmpty()) {
            return [];
        }

        $resolvedIds = [];
        $skusToLookup = [];

        foreach ($templates as $mat) {
            if ((int) $mat->branch_id === $targetBranchId) {
                $resolvedIds[] = (int) $mat->id;
            } elseif ($mat->sku) {
                $skusToLookup[] = $mat->sku;
            }
        }

        if (!empty($skusToLookup)) {
            $matched = RawMaterial::withoutGlobalScopes()
                ->withTrashed()
                ->where('branch_id', $targetBranchId)
                ->whereIn('sku', array_unique($skusToLookup))
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->all();

            $resolvedIds = array_merge($resolvedIds, $matched);
        }

        return array_values(array_unique($resolvedIds));
    }
}
