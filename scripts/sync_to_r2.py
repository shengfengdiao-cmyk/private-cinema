#!/usr/bin/env python3
"""
Parallel uploader/verifier for `public/media/` -> Cloudflare R2 (`private-cinema-media`).

Reads credentials from `.env.r2` in the repo root (or environment variables):
  R2_ACCOUNT_ID
  R2_BUCKET
  R2_ENDPOINT
  R2_ACCESS_KEY_ID
  R2_SECRET_ACCESS_KEY

Never prints or logs secret key values.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import mimetypes
import os
import sys
import threading
import time
from pathlib import Path

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MEDIA_ROOT = PROJECT_ROOT / "public" / "media"
ENV_FILE = PROJECT_ROOT / ".env.r2"

CONTENT_TYPES: dict[str, str] = {
    ".json": "application/json; charset=utf-8",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".m4v": "video/mp4",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".png": "image/png",
    ".gif": "image/gif",
}


def load_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        values[key] = val
    return values


def get_config() -> dict[str, str]:
    file_vals = load_env_file(ENV_FILE)

    def read_var(name: str) -> str:
        return (os.environ.get(name) or file_vals.get(name) or "").strip()

    account_id = read_var("R2_ACCOUNT_ID")
    bucket = read_var("R2_BUCKET")
    endpoint = read_var("R2_ENDPOINT")
    access_key = read_var("R2_ACCESS_KEY_ID")
    secret_key = read_var("R2_SECRET_ACCESS_KEY")

    if not endpoint and account_id:
        endpoint = f"https://{account_id}.r2.cloudflarestorage.com"

    missing = [
        name
        for name, val in [
            ("R2_BUCKET", bucket),
            ("R2_ENDPOINT", endpoint),
            ("R2_ACCESS_KEY_ID", access_key),
            ("R2_SECRET_ACCESS_KEY", secret_key),
        ]
        if not val
    ]
    if missing:
        raise SystemExit(
            f"ERROR: Missing required R2 config in {ENV_FILE.name} / env: {', '.join(missing)}"
        )

    return {
        "account_id": account_id,
        "bucket": bucket,
        "endpoint": endpoint,
        "access_key": access_key,
        "secret_key": secret_key,
    }


def guess_content_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in CONTENT_TYPES:
        return CONTENT_TYPES[ext]
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def cache_control_for_key(key: str) -> str:
    if key == "manifest.json":
        return "no-cache"
    return "private, max-age=86400"


def list_remote_objects(s3_client, bucket: str) -> dict[str, int]:
    remote: dict[str, int] = {}
    paginator = s3_client.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket):
        for obj in page.get("Contents", []):
            remote[obj["Key"]] = int(obj["Size"])
    return remote


def scan_local_media(media_root: Path) -> dict[str, Path]:
    if not media_root.exists():
        raise SystemExit(f"ERROR: Media directory not found: {media_root}")
    local: dict[str, Path] = {}
    for path in sorted(media_root.rglob("*")):
        if not path.is_file():
            continue
        if path.name in {".DS_Store", "Thumbs.db"}:
            continue
        key = path.relative_to(media_root).as_posix()
        local[key] = path
    return local


def format_mb(num_bytes: int) -> str:
    return f"{num_bytes / (1024 * 1024):.2f} MB"


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Sync public/media/ to Cloudflare R2 bucket."
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="Show planned uploads without modifying R2."
    )
    parser.add_argument(
        "--force", action="store_true", help="Re-upload all files even if size matches."
    )
    parser.add_argument(
        "--delete-stale",
        action="store_true",
        help="Delete remote objects that no longer exist in public/media/.",
    )
    parser.add_argument(
        "--workers", type=int, default=8, help="Concurrent upload workers (default: 8)."
    )
    args = parser.parse_args()

    cfg = get_config()
    workers = max(1, min(16, args.workers))

    s3 = boto3.client(
        "s3",
        endpoint_url=cfg["endpoint"],
        aws_access_key_id=cfg["access_key"],
        aws_secret_access_key=cfg["secret_key"],
        region_name="auto",
        config=Config(
            signature_version="s3v4",
            max_pool_connections=max(16, workers * 2),
            retries={"max_attempts": 5, "mode": "standard"},
        ),
    )

    transfer_cfg = TransferConfig(
        multipart_threshold=16 * 1024 * 1024,
        multipart_chunksize=16 * 1024 * 1024,
        max_concurrency=4,
        use_threads=True,
    )

    print(f"Scanning local media: {MEDIA_ROOT}")
    local_files = scan_local_media(MEDIA_ROOT)
    local_total_bytes = sum(p.stat().st_size for p in local_files.values())
    print(f"Local files: {len(local_files)} ({format_mb(local_total_bytes)})")

    print(f"Listing remote bucket: {cfg['bucket']} ...")
    remote_objects = list_remote_objects(s3, cfg["bucket"])
    print(f"Remote objects currently in bucket: {len(remote_objects)}")

    to_upload: list[tuple[str, Path, int]] = []
    skipped = 0
    for key, path in local_files.items():
        size = path.stat().st_size
        # Always upload manifest.json so edits with identical byte length are never missed
        if (
            not args.force
            and key != "manifest.json"
            and remote_objects.get(key) == size
        ):
            skipped += 1
            continue
        to_upload.append((key, path, size))

    # Upload smaller assets + videos cleanly, keeping manifest.json for last so live manifest
    # only updates after every media object is present in R2.
    manifest_entries = [x for x in to_upload if x[0] == "manifest.json"]
    media_entries = [x for x in to_upload if x[0] != "manifest.json"]

    stale_keys = sorted(set(remote_objects.keys()) - set(local_files.keys()))
    upload_bytes_total = sum(size for _, _, size in to_upload)

    print(
        f"Plan: upload={len(to_upload)} ({format_mb(upload_bytes_total)}), "
        f"skip={skipped}, stale={len(stale_keys)}"
    )

    if args.dry_run:
        for key, _, size in to_upload[:20]:
            print(f"  [DRY-RUN UPLOAD] {key} ({format_mb(size)})")
        if len(to_upload) > 20:
            print(f"  ... and {len(to_upload) - 20} more files")
        if args.delete_stale and stale_keys:
            for key in stale_keys[:20]:
                print(f"  [DRY-RUN DELETE] {key}")
        return

    t0 = time.time()
    lock = threading.Lock()
    done_count = 0
    done_bytes = 0
    errors: list[tuple[str, str]] = []

    def upload_one(item: tuple[str, Path, int]) -> None:
        nonlocal done_count, done_bytes
        key, path, size = item
        extra_args = {
            "ContentType": guess_content_type(path),
            "CacheControl": cache_control_for_key(key),
        }
        try:
            s3.upload_file(
                str(path),
                cfg["bucket"],
                key,
                ExtraArgs=extra_args,
                Config=transfer_cfg,
            )
            with lock:
                done_count += 1
                done_bytes += size
                if (
                    done_count % 25 == 0
                    or done_count == len(to_upload)
                    or size >= 15 * 1024 * 1024
                ):
                    elapsed = max(0.1, time.time() - t0)
                    speed = (done_bytes / (1024 * 1024)) / elapsed
                    print(
                        f"  [{done_count}/{len(to_upload)}] {key} "
                        f"({format_mb(size)}) | {format_mb(done_bytes)}/{format_mb(upload_bytes_total)} "
                        f"@ {speed:.2f} MB/s",
                        flush=True,
                    )
        except Exception as exc:
            with lock:
                errors.append((key, str(exc)))
                print(f"  [ERROR] {key}: {exc}", file=sys.stderr, flush=True)

    if media_entries:
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            list(pool.map(upload_one, media_entries))

    if errors:
        print(f"FAILED: {len(errors)} upload error(s) before manifest upload.", file=sys.stderr)
        sys.exit(1)

    for item in manifest_entries:
        upload_one(item)

    if errors:
        print(f"FAILED: {len(errors)} upload error(s).", file=sys.stderr)
        sys.exit(1)

    deleted_count = 0
    if args.delete_stale and stale_keys:
        print(f"Deleting {len(stale_keys)} stale remote object(s)...")
        for i in range(0, len(stale_keys), 1000):
            batch = [{"Key": k} for k in stale_keys[i : i + 1000]]
            s3.delete_objects(Bucket=cfg["bucket"], Delete={"Objects": batch})
            deleted_count += len(batch)

    # Final verification pass against R2
    print("Verifying remote bucket state...")
    final_remote = list_remote_objects(s3, cfg["bucket"])
    missing_remote = [k for k in local_files if k not in final_remote]
    size_mismatches = [
        (k, local_files[k].stat().st_size, final_remote[k])
        for k in local_files
        if k in final_remote and local_files[k].stat().st_size != final_remote[k]
    ]
    remote_total_bytes = sum(final_remote.values())
    elapsed_total = time.time() - t0

    print("\n=== R2 SYNC SUMMARY ===")
    print(f"Bucket:         {cfg['bucket']}")
    print(f"Uploaded:       {done_count} files ({format_mb(done_bytes)}) in {elapsed_total:.1f}s")
    print(f"Skipped:        {skipped} files")
    if args.delete_stale:
        print(f"Deleted stale:  {deleted_count} files")
    print(f"Local total:    {len(local_files)} files ({format_mb(local_total_bytes)})")
    print(f"Remote total:   {len(final_remote)} files ({format_mb(remote_total_bytes)})")
    print(f"Missing remote: {len(missing_remote)}")
    print(f"Size mismatch:  {len(size_mismatches)}")

    if missing_remote or size_mismatches:
        print("VERIFICATION FAILED!", file=sys.stderr)
        sys.exit(2)

    print("VERIFICATION PASSED: 100% of local media files match R2.")


if __name__ == "__main__":
    main()
