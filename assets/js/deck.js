(() => {
  const slides = Array.from(document.querySelectorAll('.slide'));
  if (!slides.length) return;

  const viewport = document.querySelector('.deck-viewport');
  const stageFrame = document.getElementById('stage-frame');
  const progressFill = document.getElementById('progress-fill');
  const counterEl = document.getElementById('slide-counter');
  const stepPill = document.getElementById('step-pill');
  const prevBtn = document.getElementById('btn-prev');
  const nextBtn = document.getElementById('btn-next');
  const revealAllBtn = document.getElementById('btn-reveal-all');
  const gridBtn = document.getElementById('btn-grid');
  const notesBtn = document.getElementById('btn-notes');
  const fsBtn = document.getElementById('btn-fs');
  const announcer = document.getElementById('slide-announcer');

  const overviewDialog = document.getElementById('slide-overview');
  const overviewGrid = document.getElementById('overview-grid');
  const readerDialog = document.getElementById('slide-reader');
  const readerBody = document.getElementById('reader-body');
  const daySwitcher = document.getElementById('day-switcher');

  let currentIndex = 0;
  let currentStep = 0;
  let idleTimer = null;

  function parseHash() {
    const m = window.location.hash.match(/^#slide-(\d+)$/);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      if (idx >= 0 && idx < slides.length) return idx;
    }
    return 0;
  }

  function getMaxStep(slide) {
    let max = 0;
    slide.querySelectorAll('[data-step]').forEach((el) => {
      const s = parseInt(el.dataset.step, 10);
      if (!Number.isNaN(s) && s > max) max = s;
    });
    return max;
  }

  function applyStepVisibility(slide, step) {
    slide.querySelectorAll('[data-step]').forEach((el) => {
      const s = parseInt(el.dataset.step, 10);
      if (s <= step) {
        el.classList.add('is-revealed');
      } else {
        el.classList.remove('is-revealed');
      }
    });
  }

  function updateStepUI(slide) {
    const maxStep = getMaxStep(slide);
    if (stepPill) {
      if (maxStep > 0) {
        stepPill.hidden = false;
        stepPill.textContent = `${currentStep}/${maxStep}`;
        stepPill.title = `Reveal step ${currentStep} of ${maxStep} (press → / Space to reveal next, A to show all)`;
      } else {
        stepPill.hidden = true;
      }
    }
    if (revealAllBtn) {
      revealAllBtn.hidden = maxStep === 0;
      const allDone = currentStep >= maxStep;
      revealAllBtn.setAttribute('aria-pressed', String(allDone));
      revealAllBtn.title = allDone ? 'Reset step-by-step (A)' : 'Reveal all items on slide (A)';
    }
  }

  function decodeNearby(idx) {
    for (let d = -2; d <= 2; d++) {
      const target = slides[idx + d];
      if (!target) continue;
      target.querySelectorAll('img[loading="lazy"]').forEach((img) => {
        img.loading = 'eager';
        img.removeAttribute('fetchpriority');
      });
    }
  }

  function setActiveSlide(idx, direction = 0, updateHash = true, startAtEndStep = false) {
    if (idx < 0 || idx >= slides.length) return;
    currentIndex = idx;

    slides.forEach((slide, i) => {
      const active = i === idx;
      slide.classList.remove('enter-next', 'enter-prev');
      if (active) {
        slide.classList.add('is-active');
        slide.removeAttribute('inert');
        slide.setAttribute('aria-hidden', 'false');
        if (direction > 0) slide.classList.add('enter-next');
        if (direction < 0) slide.classList.add('enter-prev');
      } else {
        slide.classList.remove('is-active');
        slide.setAttribute('inert', '');
        slide.setAttribute('aria-hidden', 'true');
      }
    });

    const activeSlide = slides[idx];
    const maxStep = getMaxStep(activeSlide);
    currentStep = startAtEndStep ? maxStep : 0;
    applyStepVisibility(activeSlide, currentStep);
    updateStepUI(activeSlide);
    decodeNearby(idx);

    const num = idx + 1;
    const total = slides.length;
    const pct = ((num / total) * 100).toFixed(2) + '%';
    if (progressFill) progressFill.style.setProperty('--progress', pct);

    const ref = activeSlide.dataset.canvaSlide ? ` · #S${activeSlide.dataset.canvaSlide}` : '';
    if (counterEl) {
      counterEl.textContent = `${String(num).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
      counterEl.title = `Slide ${num} of ${total}${ref}`;
    }

    if (prevBtn) {
      const atStart = idx === 0 && currentStep === 0;
      prevBtn.disabled = atStart;
      prevBtn.setAttribute('aria-disabled', String(atStart));
    }
    if (nextBtn) {
      const atEnd = idx === total - 1 && currentStep >= maxStep;
      nextBtn.disabled = atEnd;
      nextBtn.setAttribute('aria-disabled', String(atEnd));
    }

    if (overviewGrid) {
      overviewGrid.querySelectorAll('.thumb-btn').forEach((btn, i) => {
        btn.setAttribute('aria-current', i === idx ? 'true' : 'false');
      });
    }

    if (announcer) {
      const title = activeSlide.dataset.title || `Slide ${num}`;
      announcer.textContent = `Slide ${num} of ${total}: ${title}`;
    }

    if (updateHash) {
      const newHash = `#slide-${num}`;
      if (window.location.hash !== newHash) {
        history.replaceState(null, '', newHash);
      }
    }

    if (readerDialog && readerDialog.open) {
      populateReader(idx);
    }
  }

  function refreshNavDisabled() {
    const activeSlide = slides[currentIndex];
    const maxStep = getMaxStep(activeSlide);
    if (prevBtn) {
      const atStart = currentIndex === 0 && currentStep === 0;
      prevBtn.disabled = atStart;
      prevBtn.setAttribute('aria-disabled', String(atStart));
    }
    if (nextBtn) {
      const atEnd = currentIndex === slides.length - 1 && currentStep >= maxStep;
      nextBtn.disabled = atEnd;
      nextBtn.setAttribute('aria-disabled', String(atEnd));
    }
  }

  function nextAction(skipFragments = false) {
    const activeSlide = slides[currentIndex];
    const maxStep = getMaxStep(activeSlide);
    if (!skipFragments && currentStep < maxStep) {
      currentStep += 1;
      applyStepVisibility(activeSlide, currentStep);
      updateStepUI(activeSlide);
      refreshNavDisabled();
      if (announcer) {
        const revealed = Array.from(activeSlide.querySelectorAll(`[data-step="${currentStep}"]`))
          .map((el) => el.textContent.trim())
          .filter(Boolean)
          .join(' ');
        if (revealed) announcer.textContent = revealed;
      }
      return;
    }
    if (currentIndex < slides.length - 1) {
      setActiveSlide(currentIndex + 1, 1, true, false);
    }
  }

  function prevAction(skipFragments = false) {
    const activeSlide = slides[currentIndex];
    if (!skipFragments && currentStep > 0) {
      currentStep -= 1;
      applyStepVisibility(activeSlide, currentStep);
      updateStepUI(activeSlide);
      refreshNavDisabled();
      return;
    }
    if (currentIndex > 0) {
      setActiveSlide(currentIndex - 1, -1, true, !skipFragments);
    }
  }

  function toggleRevealAll() {
    const activeSlide = slides[currentIndex];
    const maxStep = getMaxStep(activeSlide);
    if (maxStep === 0) return;
    currentStep = currentStep < maxStep ? maxStep : 0;
    applyStepVisibility(activeSlide, currentStep);
    updateStepUI(activeSlide);
    refreshNavDisabled();
  }

  function buildOverview() {
    if (!overviewGrid) return;
    const frag = document.createDocumentFragment();
    slides.forEach((slide, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'thumb-btn';
      btn.setAttribute('aria-current', i === currentIndex ? 'true' : 'false');

      const head = document.createElement('span');
      head.className = 'thumb-head';
      const ref = slide.dataset.canvaSlide ? `#S${slide.dataset.canvaSlide}` : '';
      head.innerHTML = `<span>Slide ${i + 1}</span><span>${ref}</span>`;

      const title = document.createElement('span');
      title.className = 'thumb-title';
      title.textContent = slide.dataset.title || `Slide ${i + 1}`;

      btn.append(head, title);
      btn.addEventListener('click', () => {
        setActiveSlide(i, i > currentIndex ? 1 : -1, true, false);
        overviewDialog.close();
      });
      frag.appendChild(btn);
    });
    overviewGrid.replaceChildren(frag);
  }

  function populateReader(idx) {
    if (!readerBody) return;
    const slide = slides[idx];
    const title = slide.dataset.title || `Slide ${idx + 1}`;
    const rawLines = [];
    slide.querySelectorAll('.el-text').forEach((box) => {
      box.querySelectorAll('.p-line, .p-bullet-text').forEach((el) => {
        const t = el.textContent.trim();
        if (t) rawLines.push({ bullet: el.classList.contains('p-bullet-text'), text: t });
      });
    });

    const container = document.createElement('div');
    const h = document.createElement('h3');
    h.textContent = `${idx + 1}/${slides.length}: ${title}`;
    container.appendChild(h);

    if (rawLines.length) {
      const ul = document.createElement('ul');
      rawLines.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item.text;
        ul.appendChild(li);
      });
      container.appendChild(ul);
    } else {
      const p = document.createElement('p');
      p.textContent = slide.dataset.summary || 'Visual graphic slide.';
      container.appendChild(p);
    }

    if (slide.dataset.note) {
      const note = document.createElement('div');
      note.className = 'reader-note';
      note.textContent = slide.dataset.note;
      container.appendChild(note);
    }

    readerBody.replaceChildren(container);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function resetIdle() {
    if (!viewport) return;
    viewport.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!overviewDialog?.open && !readerDialog?.open && !daySwitcher?.matches(':popover-open')) {
        viewport.classList.add('is-idle');
      }
    }, 3200);
  }

  prevBtn?.addEventListener('click', (e) => prevAction(e.shiftKey));
  nextBtn?.addEventListener('click', (e) => nextAction(e.shiftKey));
  revealAllBtn?.addEventListener('click', toggleRevealAll);

  // Click on slide canvas advances next (unless selecting text or clicking link/button)
  stageFrame?.addEventListener('click', (e) => {
    if (e.target.closest('a, button, dialog, [popover]')) return;
    if (window.getSelection()?.toString()) return;
    nextAction(false);
  });

  gridBtn?.addEventListener('click', () => {
    buildOverview();
    overviewDialog?.showModal();
  });
  notesBtn?.addEventListener('click', () => {
    populateReader(currentIndex);
    readerDialog?.showModal();
  });
  fsBtn?.addEventListener('click', toggleFullscreen);

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.closest('dialog')?.close();
    });
  });

  document.addEventListener('keydown', (e) => {
    resetIdle();
    const inDialog = overviewDialog?.open || readerDialog?.open;
    if (inDialog) {
      if (e.key === 'Escape') {
        overviewDialog?.close();
        readerDialog?.close();
      }
      return;
    }
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'PageDown':
      case ' ':
        e.preventDefault();
        nextAction(e.shiftKey);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
      case 'PageUp':
        e.preventDefault();
        prevAction(e.shiftKey);
        break;
      case 'Home':
        e.preventDefault();
        setActiveSlide(0, -1, true, false);
        break;
      case 'End':
        e.preventDefault();
        setActiveSlide(slides.length - 1, 1, true, false);
        break;
      case 'a':
      case 'A':
        e.preventDefault();
        toggleRevealAll();
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      case 'g':
      case 'G':
        e.preventDefault();
        buildOverview();
        overviewDialog?.showModal();
        break;
      case 'n':
      case 'N':
        e.preventDefault();
        populateReader(currentIndex);
        readerDialog?.showModal();
        break;
      case 'd':
      case 'D':
        e.preventDefault();
        daySwitcher?.togglePopover?.();
        break;
    }
  });

  // Touch swipe navigation
  let touchStartX = 0;
  let touchStartY = 0;
  viewport?.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    resetIdle();
  }, { passive: true });

  viewport?.addEventListener('touchend', (e) => {
    if (e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) nextAction(false);
      else prevAction(false);
    }
  }, { passive: true });

  ['mousemove', 'pointerdown', 'touchstart'].forEach((evt) => {
    document.addEventListener(evt, resetIdle, { passive: true });
  });

  window.addEventListener('hashchange', () => {
    setActiveSlide(parseHash(), 0, false, false);
  });

  setActiveSlide(parseHash(), 0, false, false);
  resetIdle();
})();
