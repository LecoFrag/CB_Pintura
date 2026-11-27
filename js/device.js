// ============================================================
// device.js — Auto-detection of device, OS, orientation & iOS media unlock
// Runs early in <head> to prevent FOUC between desktop and mobile layouts.
// ============================================================

(function () {
    'use strict';

    const MOBILE_MAX_WIDTH = 900;
    const htmlEl = document.documentElement;

    function getOverrideMode() {
        try {
            const params = new URLSearchParams(window.location.search);
            const mode = (params.get('device') || params.get('mode') || '').toLowerCase();
            if (mode === 'mobile' || mode === 'desktop') return mode;
        } catch (_) {
            // Ignore malformed URLs
        }
        return null;
    }

    function detectDevice() {
        const ua = navigator.userAgent || '';
        const platform = navigator.platform || '';
        const maxTouchPoints = navigator.maxTouchPoints || 0;

        // Detect iOS including iPadOS 13+ (reports MacIntel with touch points)
        const isIPhoneOrIPod = /iPhone|iPod/i.test(ua);
        const isIPad = /iPad/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
        const isIOS = isIPhoneOrIPod || isIPad;
        const isAndroid = /Android/i.test(ua);
        const isMobileUA = /Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);

        const isTouch = ('ontouchstart' in window) ||
            maxTouchPoints > 0 ||
            (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

        const vw = window.innerWidth || htmlEl.clientWidth || 1024;
        const vh = window.innerHeight || htmlEl.clientHeight || 768;
        const shortestSide = Math.min(vw, vh);
        const orientation = vh >= vw ? 'portrait' : 'landscape';

        const override = getOverrideMode();
        let isMobile;

        if (override === 'mobile') {
            isMobile = true;
        } else if (override === 'desktop') {
            isMobile = false;
        } else {
            // Phones (iOS/Android), narrow viewports, or touch devices with phone/small-tablet dimensions
            isMobile = isIPhoneOrIPod ||
                (isAndroid && isMobileUA) ||
                vw <= MOBILE_MAX_WIDTH ||
                (isTouch && shortestSide <= 768);
        }

        const os = isIOS ? 'ios' : (isAndroid ? 'android' : 'other');
        const mode = isMobile ? 'mobile' : 'desktop';

        return {
            mode,
            isMobile,
            isDesktop: !isMobile,
            isIOS,
            isIPad,
            isAndroid,
            isTouch,
            os,
            orientation,
            width: vw,
            height: vh,
            override
        };
    }

    function applyClasses(info) {
        htmlEl.classList.toggle('device-mobile', info.isMobile);
        htmlEl.classList.toggle('device-desktop', info.isDesktop);
        htmlEl.classList.toggle('os-ios', info.isIOS);
        htmlEl.classList.toggle('os-android', info.isAndroid);
        htmlEl.classList.toggle('os-other', info.os === 'other');
        htmlEl.classList.toggle('input-touch', info.isTouch);
        htmlEl.classList.toggle('input-mouse', !info.isTouch);
        htmlEl.classList.toggle('orientation-portrait', info.orientation === 'portrait');
        htmlEl.classList.toggle('orientation-landscape', info.orientation === 'landscape');

        htmlEl.dataset.device = info.mode;
        htmlEl.dataset.os = info.os;
        htmlEl.dataset.orientation = info.orientation;
    }

    let currentInfo = detectDevice();
    applyClasses(currentInfo);

    // ── iOS / Mobile Media Playback & Autoplay Unlock ────────
    let mediaUnlocked = false;
    let activePhase = 'phase-setup';

    function prepareVideoElement(video) {
        if (!video) return;
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.loop = true;
        video.setAttribute('muted', '');
        video.setAttribute('playsinline', '');
        video.setAttribute('webkit-playsinline', '');
    }

    function safePlayVideo(video) {
        if (!video) return;
        prepareVideoElement(video);
        const promise = video.play();
        if (promise && typeof promise.catch === 'function') {
            promise.catch(() => {
                // Will retry automatically on next user gesture
            });
        }
    }

    /**
     * Unlocks video & audio elements inside a user gesture (critical for iOS Safari,
     * especially when phase-results triggers from a setInterval timer).
     */
    function unlockMedia() {
        if (mediaUnlocked) return;
        mediaUnlocked = true;

        const paintingVideo = document.getElementById('painting-bg-video');
        const resultsVideo = document.getElementById('results-bg-video');

        [paintingVideo, resultsVideo].forEach(video => {
            if (!video) return;
            prepareVideoElement(video);
            const shouldBePlaying =
                (video.id === 'painting-bg-video' && activePhase === 'phase-painting') ||
                (video.id === 'results-bg-video' && activePhase === 'phase-results');

            if (shouldBePlaying) {
                safePlayVideo(video);
            } else {
                // Prime the inactive video silently so iOS allows later programmatic play()
                const p = video.play();
                if (p && typeof p.then === 'function') {
                    p.then(() => {
                        if (
                            (video.id === 'painting-bg-video' && activePhase !== 'phase-painting') ||
                            (video.id === 'results-bg-video' && activePhase !== 'phase-results')
                        ) {
                            video.pause();
                            try { video.currentTime = 0; } catch (_) {}
                        }
                    }).catch(() => {});
                }
            }
        });
    }

    function syncMediaForPhase(phaseClass) {
        activePhase = phaseClass;

        const paintingVideo = document.getElementById('painting-bg-video');
        const resultsVideo = document.getElementById('results-bg-video');
        const bgImg = document.getElementById('gallery-bg-image');

        if (paintingVideo) {
            if (phaseClass === 'phase-painting') {
                safePlayVideo(paintingVideo);
            } else {
                paintingVideo.pause();
            }
        }

        if (resultsVideo) {
            if (phaseClass === 'phase-results') {
                safePlayVideo(resultsVideo);
            } else {
                resultsVideo.pause();
            }
        }

        if (bgImg) {
            bgImg.style.display = (phaseClass === 'phase-gallery') ? 'block' : 'none';
        }

        if (phaseClass !== 'phase-setup') {
            const music = document.getElementById('bg-music');
            if (music && music.paused) {
                if (!currentInfo.isIOS) {
                    const slider = document.getElementById('volume-slider');
                    music.volume = slider ? parseFloat(slider.value) : 0.5;
                }
                const p = music.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(() => {});
                }
            }
        }
    }

    function ensureActiveMediaPlaying() {
        if (activePhase === 'phase-painting') {
            const v = document.getElementById('painting-bg-video');
            if (v && v.paused) safePlayVideo(v);
        } else if (activePhase === 'phase-results') {
            const v = document.getElementById('results-bg-video');
            if (v && v.paused) safePlayVideo(v);
        }
    }

    // Re-evaluate on resize / orientation change
    let resizeRaf = null;
    function handleViewportChange() {
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
            const prevMode = currentInfo.mode;
            const prevOrient = currentInfo.orientation;
            currentInfo = detectDevice();
            applyClasses(currentInfo);

            if (prevMode !== currentInfo.mode || prevOrient !== currentInfo.orientation) {
                window.dispatchEvent(new CustomEvent('devicechange', { detail: currentInfo }));
            }
        });
    }

    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('orientationchange', () => {
        setTimeout(handleViewportChange, 120);
    }, { passive: true });

    // Unlock and resume videos on touch/click (handles iOS Low Power Mode & background resume)
    document.addEventListener('touchstart', () => {
        unlockMedia();
        ensureActiveMediaPlaying();
    }, { passive: true });

    document.addEventListener('click', () => {
        unlockMedia();
        ensureActiveMediaPlaying();
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            ensureActiveMediaPlaying();
        }
    });

    document.addEventListener('DOMContentLoaded', () => {
        prepareVideoElement(document.getElementById('painting-bg-video'));
        prepareVideoElement(document.getElementById('results-bg-video'));
    });

    // Expose globally
    window.DeviceManager = {
        get info() {
            return currentInfo;
        },
        detect: () => {
            currentInfo = detectDevice();
            applyClasses(currentInfo);
            return currentInfo;
        },
        unlockMedia,
        syncMediaForPhase,
        ensureActiveMediaPlaying
    };
})();
