// Auto Transcript & Karaoke Video Exporter Application
document.addEventListener('DOMContentLoaded', () => {
    // DOM Element References
    const videoInput = document.getElementById('videoInput');
    const audioInput = document.getElementById('audioInput');
    const srtInput = document.getElementById('srtInput');
    const videoLabel = document.getElementById('videoLabel');
    const audioLabel = document.getElementById('audioLabel');
    const srtLabel = document.getElementById('srtLabel');
    const autoTranscribeBtn = document.getElementById('autoTranscribeBtn');
    const transcribeBanner = document.getElementById('transcribeBanner');
    const transcribeBannerText = document.getElementById('transcribeBannerText');

    const showViToggle = document.getElementById('showViToggle');
    const mainVideo = document.getElementById('mainVideo');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const timeDisplay = document.getElementById('timeDisplay');
    const seekBar = document.getElementById('seekBar');
    const transcriptList = document.getElementById('transcriptList');
    const sentenceCountBadge = document.getElementById('sentenceCount');
    const exportBtn = document.getElementById('exportBtn');
    const workspace = document.getElementById('workspace');
    const modeTikTokBtn = document.getElementById('modeTikTok');
    const modeYouTubeBtn = document.getElementById('modeYouTube');
    
    const overlayEn = document.getElementById('overlayEn');
    const overlayVi = document.getElementById('overlayVi');

    const exportModal = document.getElementById('exportModal');
    const exportProgressBar = document.getElementById('exportProgressBar');
    const exportPercent = document.getElementById('exportPercent');
    const exportStatusText = document.getElementById('exportStatusText');
    const cancelExportBtn = document.getElementById('cancelExportBtn');
    const exportCanvas = document.getElementById('exportCanvas');

    // App State
    let videoFile = null;
    let audioFile = null;
    let srtSentences = [];
    let currentSentenceIndex = -1;
    let currentWordIndex = -1;
    let currentLayoutMode = 'tiktok'; // 'tiktok' (9:16) or 'youtube' (16:9)
    let isExporting = false;
    let mediaRecorder = null;
    let recordedChunks = [];

    // Toggle State (Saved in LocalStorage)
    const savedToggle = localStorage.getItem('showVietnamese');
    let showVietnamese = savedToggle !== null ? (savedToggle === 'true') : true;
    showViToggle.checked = showVietnamese;

    // Smooth Canvas Scroll State
    let canvasSmoothScrollY = 0;

    // --- 1. Event Listeners ---

    // File Uploads
    videoInput.addEventListener('change', handleVideoUpload);
    audioInput.addEventListener('change', handleAudioUpload);
    srtInput.addEventListener('change', handleSrtUpload);
    autoTranscribeBtn.addEventListener('click', startAutoTranscription);

    // Translation Toggle Change Listener
    showViToggle.addEventListener('change', (e) => {
        showVietnamese = e.target.checked;
        localStorage.setItem('showVietnamese', showVietnamese);
        renderTranscriptList();
    });

    // Video Playback Controls
    playPauseBtn.addEventListener('click', togglePlayPause);
    mainVideo.addEventListener('timeupdate', handleTimeUpdate);
    mainVideo.addEventListener('loadedmetadata', updateDurationDisplay);
    seekBar.addEventListener('input', () => {
        mainVideo.currentTime = parseFloat(seekBar.value);
    });

    // Layout Mode Switching
    modeTikTokBtn.addEventListener('click', () => setLayoutMode('tiktok'));
    modeYouTubeBtn.addEventListener('click', () => setLayoutMode('youtube'));

    // Export Button
    exportBtn.addEventListener('click', startVideoExport);
    cancelExportBtn.addEventListener('click', cancelExport);

    // --- 2. File Upload Handlers ---

    function handleVideoUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        videoFile = file;
        const videoURL = URL.createObjectURL(file);
        mainVideo.src = videoURL;
        videoLabel.textContent = `📹 ${file.name.substring(0, 18)}...`;
        
        autoTranscribeBtn.disabled = false;
        checkEnableExport();
    }

    function handleAudioUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        audioFile = file;
        audioLabel.textContent = `🎵 ${file.name.substring(0, 18)}...`;
        autoTranscribeBtn.disabled = false;
        checkEnableExport();
    }

    async function handleSrtUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        srtLabel.textContent = `📝 ${file.name.substring(0, 18)}...`;
        const text = await file.text();
        srtSentences = parseSRT(text);

        await processSentences(srtSentences);
        renderTranscriptList();
        checkEnableExport();
    }

    function checkEnableExport() {
        if ((mainVideo.src || audioFile) && srtSentences.length > 0) {
            exportBtn.disabled = false;
        }
    }

    // --- 3. Whisper AI Speech-to-Text Transcribe Engine ---

    async function startAutoTranscription() {
        if (!videoFile && !audioFile) return;

        autoTranscribeBtn.disabled = true;
        transcribeBanner.style.display = 'flex';
        transcribeBannerText.textContent = '🤖 Đang nhận diện giọng nói bằng Whisper AI...';

        try {
            const formData = new FormData();
            formData.append('file', videoFile || audioFile);

            const response = await fetch('http://localhost:5000/transcribe', {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                throw new Error("Transcribe server HTTP error");
            }

            const data = await response.json();
            if (data.status === 'success' && data.segments && data.segments.length > 0) {
                srtSentences = data.segments;
                await processSentences(srtSentences);
                renderTranscriptList();
                checkEnableExport();

                transcribeBanner.style.display = 'none';
                autoTranscribeBtn.disabled = false;
                srtLabel.textContent = `✨ Đã nhận diện ${srtSentences.length} câu thoại`;
                return;
            }
        } catch (serverErr) {
            console.warn("Backend Whisper AI server error or offline:", serverErr);
        }

        transcribeBannerText.textContent = '⚠️ Chưa kết nối được Whisper AI. Vui lòng kiểm tra server.py!';
        setTimeout(() => { transcribeBanner.style.display = 'none'; }, 4000);
        autoTranscribeBtn.disabled = false;
    }

    // --- 4. SRT Parser & Word Timing Interpolation ---

    function parseSRT(data) {
        const pattern = /(\d+)\r?\n(\d{2}:\d{2}:\d{2}[,\.]\d{3}) --> (\d{2}:\d{2}:\d{2}[,\.]\d{3})\r?\n([\s\S]*?)(?=\r?\n\r?\n|\r?\n*$)/g;
        const sentences = [];
        let match;

        while ((match = pattern.exec(data)) !== null) {
            const startTime = parseTimeToSeconds(match[2]);
            const endTime = parseTimeToSeconds(match[3]);
            const text = match[4].replace(/\r?\n/g, ' ').trim();

            if (text) {
                sentences.push({
                    id: match[1],
                    startTime,
                    endTime,
                    duration: endTime - startTime,
                    text
                });
            }
        }
        return sentences;
    }

    function parseTimeToSeconds(timeStr) {
        const parts = timeStr.replace(',', '.').split(':');
        const hours = parseFloat(parts[0]);
        const minutes = parseFloat(parts[1]);
        const seconds = parseFloat(parts[2]);
        return hours * 3600 + minutes * 60 + seconds;
    }

    async function processSentences(sentences) {
        for (let i = 0; i < sentences.length; i++) {
            const s = sentences[i];
            
            s.translation = await autoTranslate(s.text);

            if (!s.words || s.words.length === 0) {
                const wordsRaw = s.text.split(/\s+/);
                const totalChars = wordsRaw.reduce((sum, w) => sum + w.length, 0);
                
                let currentTimePointer = s.startTime;
                s.words = wordsRaw.map(wordText => {
                    const wordWeight = (wordText.length / (totalChars || 1)) * s.duration;
                    const wordStartTime = currentTimePointer;
                    const wordEndTime = currentTimePointer + wordWeight;
                    currentTimePointer = wordEndTime;

                    return {
                        text: wordText,
                        startTime: wordStartTime,
                        endTime: wordEndTime
                    };
                });
            }
        }
        sentenceCountBadge.textContent = `${sentences.length} câu thoại`;
    }

    async function autoTranslate(text) {
        try {
            const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|vi`);
            const data = await res.json();
            if (data && data.responseData && data.responseData.translatedText) {
                return data.responseData.translatedText;
            }
        } catch (e) {
            console.warn("Translation API fallback:", e);
        }
        
        return text;
    }

    // --- 5. UI Rendering & Transcript Sync ---

    function renderTranscriptList() {
        if (srtSentences.length === 0) {
            transcriptList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon">📂</div>
                    <p>Tải lên Video và chọn <b>"🎙️ Tự động tạo Phụ đề"</b> để bắt đầu</p>
                </div>`;
            return;
        }

        let html = '';
        srtSentences.forEach((s, sIndex) => {
            let wordsHTML = s.words.map((w, wIndex) => `
                <span class="word-box" id="word-${sIndex}-${wIndex}">
                    <span class="word-text">${escapeHTML(w.text)}</span>
                </span>
            `).join('');

            html += `
                <div class="sentence-card" id="sentence-${sIndex}">
                    <div class="sentence-en">${wordsHTML}</div>
                    ${showVietnamese ? `<div class="sentence-vi">${escapeHTML(s.translation)}</div>` : ''}
                </div>
            `;
        });

        transcriptList.innerHTML = html;
    }

    function escapeHTML(str) {
        return str.replace(/[&<>'"]/g, 
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    function handleTimeUpdate() {
        if (isExporting) return;

        const time = mainVideo.currentTime;
        timeDisplay.textContent = `${formatTime(time)} / ${formatTime(mainVideo.duration || 0)}`;
        seekBar.value = time;

        if (srtSentences.length === 0) return;

        let activeSIndex = -1;
        let activeWIndex = -1;

        for (let i = 0; i < srtSentences.length; i++) {
            const s = srtSentences[i];
            if (time >= s.startTime && time <= s.endTime) {
                activeSIndex = i;
                
                for (let j = 0; j < s.words.length; j++) {
                    const w = s.words[j];
                    if (time >= w.startTime && time <= w.endTime) {
                        activeWIndex = j;
                        break;
                    }
                }
                break;
            }
        }

        if (activeSIndex !== currentSentenceIndex) {
            if (currentSentenceIndex !== -1) {
                const prevCard = document.getElementById(`sentence-${currentSentenceIndex}`);
                if (prevCard) prevCard.classList.remove('active');
            }
            if (activeSIndex !== -1) {
                const nextCard = document.getElementById(`sentence-${activeSIndex}`);
                if (nextCard) {
                    nextCard.classList.add('active');
                    nextCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }

                overlayEn.textContent = srtSentences[activeSIndex].text;
                overlayVi.textContent = srtSentences[activeSIndex].translation;
            } else {
                overlayEn.textContent = '';
                overlayVi.textContent = '';
            }
            currentSentenceIndex = activeSIndex;
        }

        if (activeWIndex !== currentWordIndex || activeSIndex !== currentSentenceIndex) {
            document.querySelectorAll('.word-box.active-word').forEach(el => el.classList.remove('active-word'));

            if (activeSIndex !== -1 && activeWIndex !== -1) {
                const wordEl = document.getElementById(`word-${activeSIndex}-${activeWIndex}`);
                if (wordEl) wordEl.classList.add('active-word');
            }
            currentWordIndex = activeWIndex;
        }
    }

    function togglePlayPause() {
        if (!mainVideo.src) return;
        if (mainVideo.paused) {
            mainVideo.play();
            playPauseBtn.textContent = '⏸';
        } else {
            mainVideo.pause();
            playPauseBtn.textContent = '▶';
        }
    }

    function updateDurationDisplay() {
        seekBar.max = mainVideo.duration || 0;
        timeDisplay.textContent = `00:00 / ${formatTime(mainVideo.duration || 0)}`;
    }

    function formatTime(sec) {
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }

    function setLayoutMode(mode) {
        currentLayoutMode = mode;
        if (mode === 'tiktok') {
            workspace.className = 'workspace mode-tiktok';
            modeTikTokBtn.classList.add('active');
            modeYouTubeBtn.classList.remove('active');
        } else {
            workspace.className = 'workspace mode-youtube';
            modeYouTubeBtn.classList.add('active');
            modeYouTubeBtn.classList.remove('active');
        }
    }

    // --- 6. MP4 Video Export Engine (English + Vietnamese Multiline Word Wrapping) ---

    function wrapCanvasTextLines(ctx, text, availableWidth, font) {
        ctx.font = font;
        const words = text.split(/\s+/);
        const lines = [];
        let currentLine = '';

        words.forEach(w => {
            const testLine = currentLine ? `${currentLine} ${w}` : w;
            const metrics = ctx.measureText(testLine);
            if (metrics.width > availableWidth && currentLine) {
                lines.push(currentLine);
                currentLine = w;
            } else {
                currentLine = testLine;
            }
        });
        if (currentLine) {
            lines.push(currentLine);
        }
        return lines;
    }

    function calculateSentenceCanvasLayout(ctx, sentence, maxWidth, isViVisible) {
        ctx.font = 'bold 54px Inter, sans-serif';
        const paddingX = 36;
        const availableW = maxWidth - (paddingX * 2);
        
        const lineHeightEn = 78;
        const lineHeightVi = 48;
        const spaceBetweenWords = 22;

        // 1. Calculate English Words Multiline Wrapping Layout
        let currentX = 0;
        let lineIndex = 0;
        const wordsLayout = [];

        sentence.words.forEach(w => {
            const metrics = ctx.measureText(w.text);
            const wWidth = metrics.width;

            if (currentX + wWidth > availableW && currentX > 0) {
                lineIndex++;
                currentX = 0;
            }

            wordsLayout.push({
                word: w,
                relX: currentX,
                lineIndex: lineIndex,
                width: wWidth
            });

            currentX += wWidth + spaceBetweenWords;
        });

        const lineCountEn = lineIndex + 1;
        const totalEnHeight = lineCountEn * lineHeightEn;

        // 2. Calculate Vietnamese Translation Multiline Wrapping Layout
        let viLines = [];
        let viHeight = 0;
        let gapEnVi = 0;

        if (isViVisible && sentence.translation) {
            const viFont = 'italic 36px Inter, sans-serif';
            viLines = wrapCanvasTextLines(ctx, sentence.translation, availableW, viFont);
            viHeight = viLines.length * lineHeightVi;
            gapEnVi = 24;
        }

        const totalContentH = totalEnHeight + gapEnVi + viHeight;
        const paddingTopBottom = 40;
        const cardH = totalContentH + (paddingTopBottom * 2);

        return {
            wordsLayout,
            lineCountEn,
            totalEnHeight,
            viLines,
            viHeight,
            gapEnVi,
            paddingTopBottom,
            cardH
        };
    }

    let audioCtx = null;
    let speakerGain = null;
    const mediaSourceMap = new WeakMap();

    function getAudioTracksFromElement(element) {
        try {
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                speakerGain = audioCtx.createGain();
                speakerGain.connect(audioCtx.destination);
            }
            if (audioCtx.state === 'suspended') {
                audioCtx.resume();
            }
            if (!mediaSourceMap.has(element)) {
                const source = audioCtx.createMediaElementSource(element);
                const dest = audioCtx.createMediaStreamDestination();
                source.connect(dest);
                source.connect(speakerGain);
                mediaSourceMap.set(element, dest);
            }
            const dest = mediaSourceMap.get(element);
            return dest.stream.getAudioTracks();
        } catch (err) {
            console.warn("AudioContext capture fallback:", err);
            const stream = element.captureStream ? element.captureStream() : element.mozCaptureStream();
            return stream.getAudioTracks();
        }
    }

    function drawVideoCover(ctx, video, x, y, w, h) {
        if (!video || (video.readyState !== undefined && video.readyState < 2)) {
            return;
        }
        const vw = video.videoWidth || w;
        const vh = video.videoHeight || h;
        if (!vw || !vh) {
            try { ctx.drawImage(video, x, y, w, h); } catch (e) {}
            return;
        }
        const videoAspect = vw / vh;
        const boxAspect = w / h;
        
        let sx, sy, sw, sh;
        if (videoAspect > boxAspect) {
            sh = vh;
            sw = vh * boxAspect;
            sx = (vw - sw) / 2;
            sy = 0;
        } else {
            sw = vw;
            sh = vw / boxAspect;
            sx = 0;
            sy = (vh - sh) / 2;
        }
        try {
            ctx.drawImage(video, sx, sy, sw, sh, x, y, w, h);
        } catch (e) {
            console.warn("drawImage error:", e);
        }
    }

    async function startVideoExport() {
        if (srtSentences.length === 0) return;

        const hasVideo = !!(mainVideo.src && mainVideo.src !== '' && (videoFile || mainVideo.readyState >= 1));
        const exportAudio = document.getElementById('exportAudio');
        const bgLoopVideo = document.getElementById('bgLoopVideo');
        const bgLoopVideo2 = document.getElementById('bgLoopVideo2');
        let hasBgVideo = false;
        const CROSSFADE_DUR = 0.6;

        if (!hasVideo) {
            if (!audioFile) return;

            exportStatusText && (exportStatusText.textContent = 'Chọn video nền...');
            const bgFile = await pickBgVideo();
            if (bgFile) {
                const bgObjectUrl = URL.createObjectURL(bgFile);

                // Both videos use loop=true and run in parallel with a phase offset of CROSSFADE_DUR
                // bgLoopVideo: starts at 0, bgLoopVideo2: starts at (duration - CROSSFADE_DUR)
                // No events, no swap needed — pure math crossfade in renderFrame
                bgLoopVideo.loop = true;
                bgLoopVideo2.loop = true;
                bgLoopVideo.src = bgObjectUrl;
                bgLoopVideo2.src = bgObjectUrl;

                await Promise.all([
                    new Promise(resolve => { bgLoopVideo.onloadedmetadata = resolve; }),
                    new Promise(resolve => { bgLoopVideo2.onloadedmetadata = resolve; })
                ]);

                hasBgVideo = true;
            }

            exportAudio.src = URL.createObjectURL(audioFile);
            await new Promise(resolve => { exportAudio.onloadedmetadata = resolve; });
        }

        const mediaElement = hasVideo ? mainVideo : exportAudio;

        isExporting = true;
        document.body.classList.add('is-exporting-mode');
        canvasSmoothScrollY = 0;
        exportModal.style.display = 'flex';
        exportStatusText.textContent = 'Đang khởi tạo khung hình render...';
        exportProgressBar.style.width = '0%';
        exportPercent.textContent = '0%';

        let canvasWidth = 1080;
        let canvasHeight = 1920;

        if (currentLayoutMode === 'youtube') {
            canvasWidth = 1920;
            canvasHeight = 1080;
        }

        exportCanvas.width = canvasWidth;
        exportCanvas.height = canvasHeight;
        const ctx = exportCanvas.getContext('2d');

        const audioTracks = getAudioTracksFromElement(mediaElement);

        const canvasStream = exportCanvas.captureStream(60);
        const combinedStream = new MediaStream([
            ...canvasStream.getVideoTracks(),
            ...audioTracks
        ]);

        recordedChunks = [];
        let options = { mimeType: 'video/webm;codecs=vp9,opus' };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options = { mimeType: 'video/webm;codecs=vp8,opus' };
        }
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options = { mimeType: 'video/webm' };
        }
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options = { mimeType: 'video/mp4' };
        }

        mediaRecorder = new MediaRecorder(combinedStream, options);
        mediaRecorder.ondataavailable = (e) => {
            if (e.data.size > 0) recordedChunks.push(e.data);
        };

        mediaRecorder.onstop = () => {
            const blob = new Blob(recordedChunks, { type: 'video/mp4' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const sourceFile = videoFile || audioFile;
            const baseTitle = sourceFile ? sourceFile.name.replace(/\.[^/.]+$/, '') : 'video_export';
            const cleanTitle = baseTitle.replace(/[^\w\s\-]/gi, '').trim().replace(/\s+/g, '_') || 'video_export';
            a.download = `${cleanTitle}_${currentLayoutMode}.mp4`;
            a.click();

            exportModal.style.display = 'none';
            document.body.classList.remove('is-exporting-mode');
            isExporting = false;
            if (speakerGain) speakerGain.gain.value = 1.0;
            mediaElement.muted = false;
            mediaElement.pause();
            mediaElement.currentTime = 0;
            if (hasBgVideo) {
                bgWatchdog && clearInterval(bgWatchdog);
                bgLoopVideo.pause(); bgLoopVideo.currentTime = 0; bgLoopVideo.loop = false;
                bgLoopVideo2.pause(); bgLoopVideo2.currentTime = 0; bgLoopVideo2.loop = false;
            }
        };

        mediaElement.muted = false;
        mediaElement.volume = 1.0;
        if (speakerGain) speakerGain.gain.value = 0; // Mute speaker output during export so user doesn't hear playback, while keeping audio stream active for recorder
        mediaElement.currentTime = 0;
        await new Promise(resolve => {
            if (!mediaElement.seeking) { resolve(); return; }
            const onSeeked = () => {
                mediaElement.removeEventListener('seeked', onSeeked);
                resolve();
            };
            mediaElement.addEventListener('seeked', onSeeked);
            setTimeout(resolve, 500);
        });
        await mediaElement.play().catch(e => console.warn("Play error:", e));

        let bgWatchdog = null;
        if (hasBgVideo) {
            const bgDur = bgLoopVideo.duration || 10;
            bgLoopVideo.currentTime = 0;
            bgLoopVideo2.currentTime = Math.max(0, bgDur - CROSSFADE_DUR);

            // Wait for bgLoopVideo2 to finish seeking before playing
            await new Promise(resolve => {
                if (!bgLoopVideo2.seeking) { resolve(); return; }
                bgLoopVideo2.onseeked = () => { bgLoopVideo2.onseeked = null; resolve(); };
                setTimeout(resolve, 500); // fallback timeout
            });

            await bgLoopVideo.play();
            await bgLoopVideo2.play();

            // Watchdog: Chrome can throttle/pause off-screen video elements.
            // Force-restart every 800ms if paused unexpectedly.
            bgWatchdog = setInterval(() => {
                if (!isExporting) { clearInterval(bgWatchdog); return; }
                if (bgLoopVideo.paused && !bgLoopVideo.ended) {
                    bgLoopVideo.play().catch(() => {});
                }
                if (bgLoopVideo2.paused && !bgLoopVideo2.ended) {
                    bgLoopVideo2.play().catch(() => {});
                }
            }, 800);
        }

        mediaRecorder.start();

        function renderFrame() {
            if (!isExporting) return;

            const time = mediaElement.currentTime;
            const duration = mediaElement.duration || 1;
            const progress = Math.min((time / duration) * 100, 100);

            exportProgressBar.style.width = `${progress.toFixed(1)}%`;
            exportPercent.textContent = `${Math.floor(progress)}%`;
            exportStatusText.textContent = `Đang render video... (${formatTime(time)} / ${formatTime(duration)})`;

            ctx.fillStyle = '#0b0f19';
            ctx.fillRect(0, 0, canvasWidth, canvasHeight);

            // --- Draw background ---
            const tiktokVideoY = 130; // Top offset in TikTok mode to avoid TikTok top header/buttons UI
            const tiktokVideoH = canvasHeight * 0.42; // Video height in TikTok 9:16 layout

            if (hasVideo) {
                if (currentLayoutMode === 'tiktok') {
                    drawVideoCover(ctx, mainVideo, 0, tiktokVideoY, canvasWidth, tiktokVideoH);
                } else {
                    drawVideoCover(ctx, mainVideo, 0, 0, canvasWidth * 0.55, canvasHeight);
                }
            } else if (hasBgVideo) {
                // Pure math crossfade: bgLoopVideo (loop) + bgLoopVideo2 (loop, offset by bgDur-CROSSFADE_DUR)
                // When bgLoopVideo is in final CROSSFADE_DUR seconds, blend with bgLoopVideo2 (which is at its start)
                const bgDur = bgLoopVideo.duration || 1;
                const cycleTime = bgLoopVideo.currentTime;
                const timeLeft = bgDur - cycleTime;

                if (timeLeft <= CROSSFADE_DUR) {
                    const alpha = Math.max(0, Math.min(1, timeLeft / CROSSFADE_DUR));
                    // bgLoopVideo2 fades in (it's at/near frame 0 of its loop)
                    ctx.globalAlpha = 1 - alpha;
                    ctx.drawImage(bgLoopVideo2, 0, 0, canvasWidth, canvasHeight);
                    // bgLoopVideo fades out
                    ctx.globalAlpha = alpha;
                    ctx.drawImage(bgLoopVideo, 0, 0, canvasWidth, canvasHeight);
                    ctx.globalAlpha = 1.0;
                } else {
                    ctx.drawImage(bgLoopVideo, 0, 0, canvasWidth, canvasHeight);
                }
            }

            // --- Panel overlay ---
            if (currentLayoutMode === 'tiktok') {
                const videoY = hasVideo ? tiktokVideoY : 0;
                const videoH = hasVideo ? tiktokVideoH : canvasHeight * 0.45;
                const panelY = videoY + videoH + 20;
                const panelH = canvasHeight - panelY - 40;

                ctx.fillStyle = hasBgVideo ? 'rgba(21, 28, 44, 0.8)' : '#151c2c';
                if (ctx.roundRect) {
                    ctx.beginPath();
                    ctx.roundRect(40, panelY, canvasWidth - 80, panelH, 24);
                    ctx.fill();
                } else {
                    ctx.fillRect(40, panelY, canvasWidth - 80, panelH);
                }

                ctx.save();
                ctx.beginPath();
                if (ctx.roundRect) {
                    ctx.roundRect(40, panelY, canvasWidth - 80, panelH, 24);
                } else {
                    ctx.rect(40, panelY, canvasWidth - 80, panelH);
                }
                ctx.clip();

                renderCanvasTranscript(ctx, time, 60, panelY, panelH, canvasWidth - 120);
                ctx.restore();

            } else {
                const videoW = canvasWidth * 0.55;

                ctx.fillStyle = hasBgVideo ? 'rgba(21, 28, 44, 0.8)' : '#151c2c';
                ctx.fillRect(videoW, 0, canvasWidth - videoW, canvasHeight);

                ctx.save();
                ctx.beginPath();
                ctx.rect(videoW, 0, canvasWidth - videoW, canvasHeight);
                ctx.clip();

                renderCanvasTranscript(ctx, time, videoW + 40, 0, canvasHeight, canvasWidth - videoW - 80);
                ctx.restore();
            }

            if (!mediaElement.ended && time < duration) {
                requestAnimationFrame(renderFrame);
            } else {
                mediaRecorder.stop();
            }
        }

        renderFrame();
    }
    // Helper: open file picker and return selected file as a Promise
    function pickBgVideo() {
        return new Promise(resolve => {
            const bgVideoInput = document.getElementById('bgVideoInput');
            bgVideoInput.value = ''; // reset so same file can be re-selected
            bgVideoInput.onchange = (e) => resolve(e.target.files[0] || null);
            bgVideoInput.click();
        });
    }

    function renderCanvasTranscript(ctx, time, startX, panelTopY, panelH, maxWidth) {
        if (srtSentences.length === 0) return;

        // 1. Find active sentence index
        let activeIdx = 0;
        for (let i = 0; i < srtSentences.length; i++) {
            if (time >= srtSentences[i].startTime) {
                activeIdx = i;
            }
        }

        const cardGap = 36;
        const topMargin = 36;

        // 2. Pre-calculate layout & cumulative Y offset for all sentences
        const sentenceLayouts = srtSentences.map(s => calculateSentenceCanvasLayout(ctx, s, maxWidth, showVietnamese));

        let cumulativeY = 0;
        const sentenceTopPositions = [];

        for (let i = 0; i < sentenceLayouts.length; i++) {
            sentenceTopPositions.push(cumulativeY);
            cumulativeY += sentenceLayouts[i].cardH + cardGap;
        }

        // 3. Calculate target scroll Y — always position active card at the top (sát với video gốc)
        const activeTopPos = sentenceTopPositions[activeIdx];

        // Align top of active sentence right at top margin of panel (sát ngay bên dưới video)
        const targetScrollY = activeTopPos;

        // LERP Smooth Step Nudge Interpolation
        if (canvasSmoothScrollY === 0) {
            canvasSmoothScrollY = targetScrollY;
        } else {
            canvasSmoothScrollY += (targetScrollY - canvasSmoothScrollY) * 0.12;
        }

        const basePanelStartY = panelTopY + topMargin;

        // 4. Render visible cards relative to scroll Y
        for (let i = 0; i < srtSentences.length; i++) {
            const layout = sentenceLayouts[i];
            const cardH = layout.cardH;
            const topPos = sentenceTopPositions[i];
            const cardY = basePanelStartY + topPos - canvasSmoothScrollY;

            // Skip out of bounds cards
            if (cardY + cardH < panelTopY - 100 || cardY > panelTopY + panelH + 100) {
                continue;
            }

            const s = srtSentences[i];
            const isActiveSentence = (i === activeIdx);

            // Focus Dimming Effect
            ctx.globalAlpha = isActiveSentence ? 1.0 : 0.45;

            ctx.fillStyle = isActiveSentence ? '#1e2a40' : '#1a2336';
            ctx.strokeStyle = isActiveSentence ? '#3b82f6' : '#27354a';
            ctx.lineWidth = isActiveSentence ? 4 : 1.5;

            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(startX, cardY, maxWidth, cardH, 20);
                ctx.fill();
                ctx.stroke();
            } else {
                ctx.fillRect(startX, cardY, maxWidth, cardH);
            }

            // Render English Words with Vertical Centering Alignment
            ctx.font = 'bold 54px Inter, sans-serif';
            const baseTextY = cardY + layout.paddingTopBottom + 50;

            layout.wordsLayout.forEach(item => {
                const w = item.word;
                const wordX = startX + 36 + item.relX;
                const wordY = baseTextY + (item.lineIndex * 78);
                const isActiveWord = isActiveSentence && (time >= w.startTime && time <= w.endTime);

                if (isActiveWord) {
                    ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
                    ctx.strokeStyle = '#22c55e';
                    ctx.lineWidth = 3.5;
                    ctx.fillRect(wordX - 6, wordY - 48, item.width + 12, 64);
                    ctx.strokeRect(wordX - 6, wordY - 48, item.width + 12, 64);

                    ctx.fillStyle = '#4ade80';
                } else {
                    ctx.fillStyle = '#ffffff';
                }

                ctx.fillText(w.text, wordX, wordY);
            });

            // Render Vietnamese Translation Multiline Lines with Word-Wrap
            if (showVietnamese && layout.viLines && layout.viLines.length > 0) {
                ctx.font = 'italic 36px Inter, sans-serif';
                ctx.fillStyle = '#cbd5e1';
                const baseViY = baseTextY + layout.totalEnHeight + layout.gapEnVi - 16;

                layout.viLines.forEach((viLineText, index) => {
                    ctx.fillText(viLineText, startX + 36, baseViY + (index * 48));
                });
            }

            // Reset opacity alpha for next element
            ctx.globalAlpha = 1.0;
        }
    }

    function cancelExport() {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
        isExporting = false;
        document.body.classList.remove('is-exporting-mode');
        exportModal.style.display = 'none';
        if (speakerGain) speakerGain.gain.value = 1.0;
        mainVideo.muted = false;
        mainVideo.pause();
        const exportAudio = document.getElementById('exportAudio');
        if (exportAudio) exportAudio.pause();
        const bgLoopVideo = document.getElementById('bgLoopVideo');
        if (bgLoopVideo) { bgLoopVideo.pause(); bgLoopVideo.currentTime = 0; }
        const bgLoopVideo2 = document.getElementById('bgLoopVideo2');
        if (bgLoopVideo2) { bgLoopVideo2.pause(); bgLoopVideo2.currentTime = 0; }
    }
});
