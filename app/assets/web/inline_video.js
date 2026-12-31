import { app } from "../../scripts/app.js";

app.registerExtension({
    name: "Comfy.InlineAssetVideoPlayer",
    setup() {
        const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        const VIDEO_EXT_RE = /\.(mp4|webm|mkv|mov)(\?|$)/i;
        const SENTINEL_PREFIX = "00000000-0000-0000-0000-";

        // Target [data-asset-grid-scroller] directly: move CSS row-gap (0.5rem) into
        // [data-virtual-grid-item] padding-bottom so VirtualGrid's rowsToHeight() matches
        // actual row height to the exact sub-pixel at every sidebar width.
        if (!document.getElementById("fork-asset-grid-gap-fix")) {
            const style = document.createElement("style");
            style.id = "fork-asset-grid-gap-fix";
            style.textContent = `
                [data-asset-grid-scroller] > div:has(> [data-virtual-grid-item]) {
                    row-gap: 0px !important;
                }
                [data-asset-grid-scroller] [data-virtual-grid-item] {
                    padding-bottom: 0.5rem !important;
                    box-sizing: border-box !important;
                }
            `;
            document.head.appendChild(style);
        }

        function swapWebpVideoToImg(videoEl) {
            if (!videoEl || videoEl.dataset.inlinePlayer === "1") return;
            const src = videoEl.currentSrc || videoEl.getAttribute("src") || "";
            if (!src) return;

            const isWebpUrl = /\.webp(\?|$)/i.test(src);
            const hasMediaError = videoEl.error && videoEl.error.code === 4;
            if (!isWebpUrl && !hasMediaError) return;

            const img = document.createElement("img");
            img.src = src;
            img.className = videoEl.className;
            img.style.cssText = videoEl.style.cssText;
            img.style.objectFit = "cover";
            img.style.width = "100%";
            img.style.height = "100%";
            img.dataset.webpPoster = "1";

            videoEl.replaceWith(img);
        }

        function isSentinelText(text) {
            return (
                text.includes("Click to Load 20 More") ||
                text.includes("prior items are paused") ||
                text.includes("hard cap reached") ||
                text.includes("Fetching the next 20")
            );
        }

        function findSentinelGridItem(startEl) {
            if (!startEl) return null;
            const gridItem = startEl.closest("[data-virtual-grid-item]");
            if (!gridItem) return null;
            const text = (gridItem.textContent || "").trim();
            if (isSentinelText(text) || gridItem.innerHTML.includes(SENTINEL_PREFIX)) {
                return gridItem;
            }
            return null;
        }

        function styleSentinelCards() {
            const scroller = document.querySelector("[data-asset-grid-scroller]");
            if (!scroller) return;

            const gridItems = scroller.querySelectorAll("[data-virtual-grid-item]");
            if (!gridItems.length) return;

            let innerHeight = 0;
            for (const item of gridItems) {
                const txt = (item.textContent || "").trim();
                if (!isSentinelText(txt) && !item.innerHTML.includes(SENTINEL_PREFIX) && item.firstElementChild) {
                    const h = item.firstElementChild.getBoundingClientRect().height;
                    if (h > 0) {
                        innerHeight = h;
                        break;
                    }
                }
            }

            for (const item of gridItems) {
                const text = (item.textContent || "").trim();
                if (!isSentinelText(text) && !item.innerHTML.includes(SENTINEL_PREFIX)) continue;

                const isHardCap = text.includes("hard cap reached");
                const innerBox = item.firstElementChild;
                if (!innerBox) continue;

                if (innerHeight > 0) {
                    innerBox.style.height = `${innerHeight}px`;
                    innerBox.style.minHeight = `${innerHeight}px`;
                    innerBox.style.maxHeight = `${innerHeight}px`;
                }

                if (item.dataset.loadingMore !== "1") {
                    innerBox.style.display = "flex";
                    innerBox.style.alignItems = "center";
                    innerBox.style.justifyContent = "center";
                    innerBox.style.textAlign = "center";
                    innerBox.style.padding = "12px";
                    innerBox.style.boxSizing = "border-box";
                    innerBox.style.cursor = isHardCap ? "default" : "pointer";
                    innerBox.style.border = isHardCap ? "1px solid #854d0e" : "1px solid #777";
                    innerBox.style.background = isHardCap ? "rgba(180, 83, 9, 0.16)" : "rgba(255, 255, 255, 0.08)";
                    innerBox.style.borderRadius = "8px";
                }
            }
        }

        function triggerAssetsReload() {
            if (app.api && typeof app.api.dispatchEvent === "function") {
                app.api.dispatchEvent(new CustomEvent("assets.seed.completed", { detail: { phase: "full" } }));
                return;
            }

            const refreshBtn = document.querySelector("button[aria-label*='Refresh' i], button[title*='Refresh' i]");
            if (refreshBtn) {
                refreshBtn.click();
            }
        }

        document.addEventListener("error", (e) => {
            if (e.target && e.target.tagName === "VIDEO") {
                swapWebpVideoToImg(e.target);
            }
        }, true);

        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.tagName === "VIDEO") {
                        swapWebpVideoToImg(node);
                    } else if (node.querySelectorAll) {
                        node.querySelectorAll("video").forEach(swapWebpVideoToImg);
                    }
                }
            }
            styleSentinelCards();
        });
        observer.observe(document.body, { childList: true, subtree: true });

        window.addEventListener("resize", styleSentinelCards);

        document.addEventListener("dblclick", (e) => {
            if (e.target.closest("video[data-inline-player='1']")) {
                e.stopPropagation();
                e.stopImmediatePropagation();
            }
        }, true);

        document.addEventListener("click", async (e) => {
            const sentinelItem = findSentinelGridItem(e.target);
            if (sentinelItem) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();

                if ((sentinelItem.textContent || "").includes("hard cap reached")) {
                    return;
                }

                if (sentinelItem.dataset.loadingMore === "1") return;
                sentinelItem.dataset.loadingMore = "1";

                const innerBox = sentinelItem.firstElementChild || sentinelItem;
                innerBox.style.cursor = "wait";
                innerBox.style.border = "1px solid #3b82f6";
                innerBox.style.background = "rgba(59, 130, 246, 0.16)";
                innerBox.innerHTML = `<div style="padding: 16px; text-align: center; font-weight: 500; color: #93c5fd;">Fetching the next 20 historical assets...</div>`;

                try {
                    await Promise.all([
                        fetch("/api/assets/load-more-prior", { method: "POST" }),
                        new Promise((resolve) => setTimeout(resolve, 4000)),
                    ]);
                    sentinelItem.style.display = "none";
                    triggerAssetsReload();
                } catch (err) {
                    sentinelItem.dataset.loadingMore = "0";
                    innerBox.style.cursor = "pointer";
                    sentinelItem.style.display = "";
                    innerBox.textContent = "Failed to load more — Click to retry";
                }
                return;
            }

            const card = e.target.closest("[data-asset-id], .asset-card, .p-dataview-content [role='listitem'], [class*='AssetCard']");
            if (!card) return;

            if (e.target.closest("button, [role='menuitem'], video[data-inline-player='1']")) return;

            let assetId = card.getAttribute("data-asset-id") || card.dataset?.assetId;
            if (!assetId) {
                const htmlMatch = card.innerHTML.match(UUID_RE);
                if (htmlMatch) assetId = htmlMatch[0];
            }

            const hasSwappedPoster = Boolean(card.querySelector("img[data-webp-poster='1']"));
            const cardText = (card.textContent || "").trim();
            const titleEl = card.querySelector("[title]");
            const titleText = (titleEl?.getAttribute("title") || "").trim();
            // Strictly check final file extension only (.mp4, .webm, .mkv, .mov) or swapped .webp poster
            const isVideo = hasSwappedPoster || VIDEO_EXT_RE.test(titleText) || VIDEO_EXT_RE.test(cardText);

            if (!isVideo || !assetId || assetId.startsWith(SENTINEL_PREFIX)) return;

            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            const mediaTarget = card.querySelector("img[data-webp-poster='1'], img, video") || card.firstElementChild;
            if (!mediaTarget) return;

            const video = document.createElement("video");
            video.dataset.inlinePlayer = "1";
            video.src = `/api/assets/${assetId}/content?disposition=inline`;
            video.controls = true;
            video.autoplay = true;
            video.loop = true;
            video.playsInline = true;
            video.style.width = "100%";
            video.style.height = "100%";
            video.style.objectFit = "contain";
            video.style.backgroundColor = "#000";

            if (mediaTarget.tagName === "IMG" || mediaTarget.tagName === "VIDEO") {
                mediaTarget.replaceWith(video);
            } else {
                mediaTarget.innerHTML = "";
                mediaTarget.appendChild(video);
            }
        }, true);
    }
});