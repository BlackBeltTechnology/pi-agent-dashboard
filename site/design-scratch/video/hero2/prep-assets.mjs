#!/usr/bin/env node
/**
 * The 1920x1200 scene plates under `assets/` are COMMITTED. They were cut once from the docs PNG
 * screenshots (`packages/docs-site/public/screenshots`), which no longer exist: the docs now ship
 * recorded HTML frames (`packages/docs-site/frames`), not images. This script therefore has nothing
 * to read and does nothing.
 *
 * To make new plates, screenshot the live dashboard at 1920x1200 yourself and cover-fit crop with
 * `magick <src> -resize 1920x1200^ -gravity north -extent 1920x1200 -strip -quality 92 <dst>`
 * (never `-resize WxH!`, which stretches). See change: add-public-docs-animated-tutorials (D17).
 */
console.log("prep-assets: plates under assets/ are committed; the PNG source tree is gone. Nothing to do.");
