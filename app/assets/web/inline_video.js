import { app } from "../../scripts/app.js";

app.registerExtension({
    name: "Comfy.InlineAssetVideoPlayer",
    setup() {
        const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        const VIDEO_EXT_RE = /\.(mp4|webm|mkv|mov)(\?|$)/i;
        const SENTINEL_PREFIX = "00000000-0000-0000-0000-";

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
                [data-asset-id^="${SENTINEL_PREFIX}"] {
                    cursor: pointer !important;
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

        function triggerAssetsReload() {
            if (app.api && typeof app.api.dispatchEvent === "function") {
                app.api.dispatchEvent(new CustomEvent("assets.seed.completed", { detail: { phase: "full" } }));
                return;
            }
            const refreshBtn = document.querySelector("button[aria-label*='Refresh' i], button[title*='Refresh' i]");
            if (refreshBtn) refreshBtn.click();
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
        });
        observer.observe(document.body, { childList: true, subtree: true });

        // 1. Single-click: ONLY intercept the sentinel card; let all normal asset cards pass through untouched
        document.addEventListener("click", async (e) => {
            const card = e.target.closest("[data-asset-id], .asset-card, .p-dataview-content [role='listitem'], [class*='AssetCard']");
            if (!card) return;

            let assetId = card.getAttribute("data-asset-id") || card.dataset?.assetId;
            if (!assetId) {
                const htmlMatch = card.innerHTML.match(UUID_RE);
                if (htmlMatch) assetId = htmlMatch[0];
            }

            if (!assetId || !assetId.startsWith(SENTINEL_PREFIX)) return;

            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            const cardText = (card.textContent || "").trim();
            if (cardText.toLowerCase().includes("hard cap reached")) return;
            if (card.dataset.loadingMore === "1") return;
            card.dataset.loadingMore = "1";

            const imgBox = card.querySelector("img")?.parentElement || card;
            if (window.getComputedStyle(imgBox).position === "static") {
                imgBox.style.position = "relative";
            }
            const overlay = document.createElement("div");
            overlay.style.cssText =
                "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;" +
                "background:rgba(24,24,27,0.92);color:#93c5fd;font-weight:600;text-align:center;" +
                "padding:12px;border-radius:8px;z-index:10;pointer-events:none;";
            overlay.textContent = "Fetching the next 20 historical assets...";
            imgBox.appendChild(overlay);

            try {
                await Promise.all([
                    fetch("/api/assets/load-more-prior", { method: "POST" }),
                    new Promise((resolve) => setTimeout(resolve, 4000)),
                ]);
                triggerAssetsReload();
            } catch (err) {
                card.dataset.loadingMore = "0";
                overlay.remove();
            }
        }, true);

        // 2. Double-click: play video cards inline right inside the grid
        document.addEventListener("dblclick", (e) => {
            if (e.target.closest("video[data-inline-player='1']")) {
                e.stopPropagation();
                e.stopImmediatePropagation();
                return;
            }

            const card = e.target.closest("[data-asset-id], .asset-card, .p-dataview-content [role='listitem'], [class*='AssetCard']");
            if (!card) return;
            if (e.target.closest("button, [role='menuitem']")) return;

            let assetId = card.getAttribute("data-asset-id") || card.dataset?.assetId;
            if (!assetId) {
                const htmlMatch = card.innerHTML.match(UUID_RE);
                if (htmlMatch) assetId = htmlMatch[0];
            }
            if (!assetId || assetId.startsWith(SENTINEL_PREFIX)) return;

            const hasSwappedPoster = Boolean(card.querySelector("img[data-webp-poster='1']"));
            const cardText = (card.textContent || "").trim();
            const titleEl = card.querySelector("[title]");
            const titleText = (titleEl?.getAttribute("title") || "").trim();
            const isVideo = hasSwappedPoster || VIDEO_EXT_RE.test(titleText) || VIDEO_EXT_RE.test(cardText);

            if (!isVideo) return;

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