<?php

namespace App\Support;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Centralized media storage helper supporting both local `public` disk (Laragon dev)
 * and S3-compatible object storage (`r2` Cloudflare R2 on Railway production).
 */
class MediaStorage
{
    public static function diskName(): string
    {
        $disk = (string) config('filesystems.media_disk', 'public');
        return $disk !== '' ? $disk : 'public';
    }

    public static function store(UploadedFile $file, string $directory): string
    {
        $disk = self::diskName();
        $extension = strtolower($file->getClientOriginalExtension() ?: $file->guessExtension() ?: 'png');
        $filename = Str::uuid()->toString() . '.' . $extension;
        $directory = trim($directory, '/');

        return $file->storeAs($directory, $filename, [
            'disk' => $disk,
            'visibility' => 'public',
        ]);
    }

    public static function delete(?string $path): void
    {
        if (!$path || self::isAbsoluteUrl($path)) {
            return;
        }

        Storage::disk(self::diskName())->delete($path);
    }

    public static function copy(?string $sourcePath, string $directory = 'products'): ?string
    {
        if (!$sourcePath || self::isAbsoluteUrl($sourcePath)) {
            return $sourcePath;
        }

        $disk = Storage::disk(self::diskName());
        if (!$disk->exists($sourcePath)) {
            return null;
        }

        $extension = strtolower(pathinfo($sourcePath, PATHINFO_EXTENSION) ?: 'png');
        $targetPath = trim($directory, '/') . '/' . Str::uuid()->toString() . '.' . $extension;
        $disk->copy($sourcePath, $targetPath);

        return $targetPath;
    }

    public static function url(?string $path): ?string
    {
        if (!$path) {
            return null;
        }

        if (self::isAbsoluteUrl($path)) {
            return $path;
        }

        $diskName = self::diskName();
        if ($diskName === 'public') {
            return asset('storage/' . ltrim($path, '/'));
        }

        return Storage::disk($diskName)->url($path);
    }

    private static function isAbsoluteUrl(string $path): bool
    {
        return str_starts_with($path, 'http://') || str_starts_with($path, 'https://');
    }
}
