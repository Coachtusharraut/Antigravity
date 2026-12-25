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
  const hideBtn = document.getElementById('btn-hide');
  const editBtn = document.getElementById('btn-edit');
  const gridBtn = document.getElementById('btn-grid');
  const notesBtn = document.getElementById('btn-notes');
  const fsBtn = document.getElementById('btn-fs');
  const announcer = document.getElementById('slide-announcer');
  const toastEl = document.getElementById('deck-toast');

  const editBar = document.getElementById('edit-bar');
  const editSavedStatus = document.getElementById('edit-saved-status');
  const editResetBtn = document.getElementById('btn-edit-reset');
  const editDoneBtn = document.getElementById('btn-edit-done');

  const overviewDialog = document.getElementById('slide-overview');
  const overviewGrid = document.getElementById('overview-grid');
  const unhideAllBtn = document.getElementById('btn-unhide-all');
  const readerDialog = document.getElementById('slide-reader');
  const readerBody = document.getElementById('reader-body');
  const daySwitcher = document.getElementById('day-switcher');

  const deckSlug = document.body.dataset.deckSlug || window.location.pathname.split('/').pop() || 'deck';
  const HIDDEN_STORAGE_KEY = `detox_hidden_${deckSlug}`;
  const EDITS_STORAGE_KEY = `detox_edits_${deckSlug}`;

  let currentIndex = 0;
  let currentStep = 0;
  let editMode = false; // Strictly locked by default; only activated by pressing Edit button
  let idleTimer = null;
  let toastTimer = null;

  function readJsonStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    try {
      window.localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage quota/private mode errors gracefully
    }
  }

  function getSlideKey(slide, idx) {
    return slide.dataset.canvaSlide ? `S${slide.dataset.canvaSlide}` : `idx_${idx}`;
  }

  const hiddenList = readJsonStorage(HIDDEN_STORAGE_KEY, []);
  const hiddenSet = new Set(Array.isArray(hiddenList) ? hiddenList : []);
  const editsMap = readJsonStorage(EDITS_STORAGE_KEY, {});
  const originalBoxes = new Map();

  function sanitizeHtmlFragment(htmlStr) {
    const tpl = document.createElement('template');
    tpl.innerHTML = htmlStr;
    tpl.content.querySelectorAll('script, style, iframe, object, embed').forEach((el) => el.remove());
    tpl.content.querySelectorAll('*').forEach((el) => {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
      for (const attr of Array.from(el.attributes)) {
        if (/^on/i.test(attr.name) || (attr.name === 'href' && /^javascript:/i.test(attr.value))) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return tpl.innerHTML;
  }

  function refreshSlideTitleFromDOM(slide) {
    const textBoxes = Array.from(slide.querySelectorAll('.el-text')).sort(
      (a, b) => (parseFloat(a.style.top) || 0) - (parseFloat(b.style.top) || 0)
    );
    if (!textBoxes.length) return;
    let bestText = '';
    for (const box of textBoxes) {
      const txt = box.innerText.replace(/\s+/g, ' ').trim();
      if (txt) {
        bestText = txt;
        break;
      }
    }
    if (bestText) {
      slide.dataset.title = bestText.length > 95 ? `${bestText.slice(0, 92)}...` : bestText;
    }
  }

  // Snapshot original HTML and apply any saved local text edits
  slides.forEach((slide, idx) => {
    const key = getSlideKey(slide, idx);
    const boxes = Array.from(slide.querySelectorAll('.el-text'));
    originalBoxes.set(key, {
      title: slide.dataset.title || `Slide ${idx + 1}`,
      htmls: boxes.map((b) => b.innerHTML),
    });
    const savedBoxes = editsMap[key];
    if (Array.isArray(savedBoxes)) {
      boxes.forEach((box, bi) => {
        if (typeof savedBoxes[bi] === 'string') {
          box.innerHTML = sanitizeHtmlFragment(savedBoxes[bi]);
        }
      });
      refreshSlideTitleFromDOM(slide);
    }
  });

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2600);
  }

  function isSlideHidden(idx) {
    return hiddenSet.has(getSlideKey(slides[idx], idx));
  }

  function getVisibleIndices() {
    const vis = [];
    slides.forEach((_, i) => {
      if (!isSlideHidden(i)) vis.push(i);
    });
    return vis;
  }

  function saveHiddenSet() {
    writeJsonStorage(HIDDEN_STORAGE_KEY, Array.from(hiddenSet));
  }

  function saveEditsMap() {
    writeJsonStorage(EDITS_STORAGE_KEY, editsMap);
  }

  function findNearestVisibleIndex(targetIdx) {
    const vis = getVisibleIndices();
    if (!vis.length) return 0;
    if (!isSlideHidden(targetIdx)) return targetIdx;
    const after = vis.find((i) => i >= targetIdx);
    if (after !== undefined) return after;
    return vis[vis.length - 1];
  }

  function parseHash() {
    const m = window.location.hash.match(/^#slide-(\d+)$/);
    if (m) {
      const idx = parseInt(m[1], 10) - 1;
      if (idx >= 0 && idx < slides.length) return findNearestVisibleIndex(idx);
    }
    return findNearestVisibleIndex(0);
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

  function applyEditableToSlide(slide, enable) {
    slide.querySelectorAll('[contenteditable]').forEach((el) => {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
    });
    if (!enable) return;
    slide.querySelectorAll('.el-text').forEach((box) => {
      box.querySelectorAll('.p-line:not([aria-hidden="true"]), .p-bullet-text').forEach((target) => {
        const firstSpan = target.querySelector('span');
        if (firstSpan) {
          if (!target.style.fontFamily && firstSpan.style.fontFamily) target.style.fontFamily = firstSpan.style.fontFamily;
          if (!target.style.fontWeight && firstSpan.style.fontWeight) target.style.fontWeight = firstSpan.style.fontWeight;
          if (!target.style.color && firstSpan.style.color) target.style.color = firstSpan.style.color;
        }
        target.contentEditable = 'true';
        target.setAttribute('spellcheck', 'true');
      });
    });
  }

  function serializeSlideEdits(idx) {
    const slide = slides[idx];
    const key = getSlideKey(slide, idx);
    const boxes = Array.from(slide.querySelectorAll('.el-text'));
    editsMap[key] = boxes.map((box) => sanitizeHtmlFragment(box.innerHTML));
    saveEditsMap();
    refreshSlideTitleFromDOM(slide);
    if (editSavedStatus) editSavedStatus.textContent = 'Saved';
  }

  function setEditMode(enable) {
    editMode = Boolean(enable);
    stageFrame?.classList.toggle('is-editing', editMode);
    if (editBtn) {
      editBtn.setAttribute('aria-pressed', String(editMode));
      editBtn.title = editMode ? 'Finish editing slide' : 'Edit this slide (locked unless pressed)';
    }
    if (editBar) editBar.hidden = !editMode;
    slides.forEach((s, i) => applyEditableToSlide(s, editMode && i === currentIndex));
    const activeSlide = slides[currentIndex];
    const maxStep = getMaxStep(activeSlide);
    if (editMode) {
      if (maxStep > 0 && currentStep < maxStep) {
        currentStep = maxStep;
        applyStepVisibility(activeSlide, currentStep);
        updateStepUI(activeSlide);
        refreshNavDisabled();
      }
      if (editSavedStatus) editSavedStatus.textContent = 'Saved';
      showToast('Edit access enabled — click any text on slide');
    } else {
      showToast('Edit access locked — presentation mode active');
    }
  }

  function resetCurrentSlideEdits() {
    const slide = slides[currentIndex];
    const key = getSlideKey(slide, currentIndex);
    const orig = originalBoxes.get(key);
    if (!orig) return;
    const boxes = Array.from(slide.querySelectorAll('.el-text'));
    boxes.forEach((box, bi) => {
      if (typeof orig.htmls[bi] === 'string') {
        box.innerHTML = orig.htmls[bi];
      }
    });
    slide.dataset.title = orig.title;
    delete editsMap[key];
    saveEditsMap();
    applyEditableToSlide(slide, editMode);
    const maxStep = getMaxStep(slide);
    currentStep = editMode ? maxStep : 0;
    applyStepVisibility(slide, currentStep);
    updateStepUI(slide);
    if (readerDialog?.open) populateReader(currentIndex);
    if (overviewDialog?.open) buildOverview();
    if (editSavedStatus) editSavedStatus.textContent = 'Reset';
    showToast('Restored original slide text');
  }

  function refreshNavDisabled() {
    const vis = getVisibleIndices();
    const visPos = vis.indexOf(currentIndex);
    const activeSlide = slides[currentIndex];
    const maxStep = getMaxStep(activeSlide);
    if (prevBtn) {
      const atStart = visPos <= 0 && currentStep === 0;
      prevBtn.disabled = atStart;
      prevBtn.setAttribute('aria-disabled', String(atStart));
    }
    if (nextBtn) {
      const atEnd = (visPos < 0 || visPos >= vis.length - 1) && currentStep >= maxStep;
      nextBtn.disabled = atEnd;
      nextBtn.setAttribute('aria-disabled', String(atEnd));
    }
  }

  function updateCounterAndProgress(idx) {
    const activeSlide = slides[idx];
    const vis = getVisibleIndices();
    const visPos = Math.max(0, vis.indexOf(idx));
    const visTotal = Math.max(1, vis.length);
    const visNum = visPos + 1;

    const pct = ((visNum / visTotal) * 100).toFixed(2) + '%';
    if (progressFill) progressFill.style.setProperty('--progress', pct);

    const hiddenCount = slides.length - vis.length;
    const ref = activeSlide.dataset.canvaSlide ? ` · #S${activeSlide.dataset.canvaSlide}` : '';
    const hiddenNote = hiddenCount > 0 ? ` · ${hiddenCount} hidden` : '';
    if (counterEl) {
      counterEl.textContent = `${String(visNum).padStart(2, '0')} / ${String(visTotal).padStart(2, '0')}`;
      counterEl.title = `Slide ${visNum} of ${visTotal}${ref}${hiddenNote}`;
    }

    if (overviewGrid) {
      overviewGrid.querySelectorAll('.thumb-card').forEach((card, i) => {
        card.setAttribute('data-current', i === idx ? 'true' : 'false');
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
      applyEditableToSlide(slide, editMode && active);
    });

    const activeSlide = slides[idx];
    const maxStep = getMaxStep(activeSlide);
    currentStep = (editMode || startAtEndStep) ? maxStep : 0;
    applyStepVisibility(activeSlide, currentStep);
    updateStepUI(activeSlide);
    decodeNearby(idx);
    updateCounterAndProgress(idx);
    refreshNavDisabled();

    if (announcer) {
      const title = activeSlide.dataset.title || `Slide ${idx + 1}`;
      announcer.textContent = title;
    }

    if (updateHash) {
      const newHash = `#slide-${idx + 1}`;
      if (window.location.hash !== newHash) {
        history.replaceState(null, '', newHash);
      }
    }

    if (readerDialog && readerDialog.open) {
      populateReader(idx);
    }
  }

  function toggleHideSlide(targetIdx = currentIndex) {
    const slide = slides[targetIdx];
    const key = getSlideKey(slide, targetIdx);
    const currentlyHidden = hiddenSet.has(key);
    const vis = getVisibleIndices();

    if (!currentlyHidden && vis.length <= 1) {
      showToast('Cannot hide the last remaining visible slide');
      return;
    }

    if (currentlyHidden) {
      hiddenSet.delete(key);
      saveHiddenSet();
      showToast(`Restored slide #S${slide.dataset.canvaSlide || targetIdx + 1} to presentation`);
      updateCounterAndProgress(currentIndex);
      refreshNavDisabled();
      if (overviewDialog?.open) buildOverview();
      return;
    }

    // Hide slide
    hiddenSet.add(key);
    saveHiddenSet();
    const newVis = getVisibleIndices();

    if (targetIdx === currentIndex) {
      const nextVis = newVis.find((i) => i > targetIdx);
      const fallback = nextVis !== undefined ? nextVis : newVis[newVis.length - 1];
      setActiveSlide(fallback, 1, true, false);
    } else {
      updateCounterAndProgress(currentIndex);
      refreshNavDisabled();
    }
    if (overviewDialog?.open) buildOverview();
    showToast('Slide hidden — restore anytime in Grid (G)');
  }

  function unhideAllSlides() {
    if (!hiddenSet.size) return;
    hiddenSet.clear();
    saveHiddenSet();
    updateCounterAndProgress(currentIndex);
    refreshNavDisabled();
    if (overviewDialog?.open) buildOverview();
    showToast('All slides restored to presentation');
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
    const vis = getVisibleIndices();
    const visPos = vis.indexOf(currentIndex);
    if (visPos >= 0 && visPos < vis.length - 1) {
      setActiveSlide(vis[visPos + 1], 1, true, false);
    } else if (visPos < 0 && vis.length) {
      setActiveSlide(findNearestVisibleIndex(currentIndex), 1, true, false);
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
    const vis = getVisibleIndices();
    const visPos = vis.indexOf(currentIndex);
    if (visPos > 0) {
      setActiveSlide(vis[visPos - 1], -1, true, !skipFragments);
    } else if (visPos < 0 && vis.length) {
      setActiveSlide(findNearestVisibleIndex(currentIndex), -1, true, false);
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
    const vis = getVisibleIndices();
    if (unhideAllBtn) {
      if (hiddenSet.size > 0) {
        unhideAllBtn.hidden = false;
        unhideAllBtn.textContent = `Show ${hiddenSet.size} Hidden`;
      } else {
        unhideAllBtn.hidden = true;
      }
    }

    const frag = document.createDocumentFragment();
    slides.forEach((slide, i) => {
      const hidden = isSlideHidden(i);
      const key = getSlideKey(slide, i);
      const edited = Boolean(editsMap[key]);

      const card = document.createElement('div');
      card.className = `thumb-card${hidden ? ' is-hidden' : ''}`;
      card.setAttribute('data-current', i === currentIndex ? 'true' : 'false');

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'thumb-btn';

      const head = document.createElement('span');
      head.className = 'thumb-head';
      const visNum = vis.indexOf(i);
      const leftSpan = document.createElement('span');
      leftSpan.textContent = hidden ? 'Hidden' : `Slide ${visNum + 1}`;
      const rightSpan = document.createElement('span');
      rightSpan.style.display = 'inline-flex';
      rightSpan.style.alignItems = 'center';
      rightSpan.style.gap = '4px';
      if (hidden) {
        const hb = document.createElement('span');
        hb.className = 'thumb-badge-hidden';
        hb.textContent = 'HIDDEN';
        rightSpan.appendChild(hb);
      }
      if (edited) {
        const eb = document.createElement('span');
        eb.className = 'thumb-badge-edited';
        eb.textContent = 'EDITED';
        rightSpan.appendChild(eb);
      }
      if (slide.dataset.canvaSlide) {
        const rb = document.createElement('span');
        rb.textContent = `#S${slide.dataset.canvaSlide}`;
        rightSpan.appendChild(rb);
      }
      head.append(leftSpan, rightSpan);

      const title = document.createElement('span');
      title.className = 'thumb-title';
      title.textContent = slide.dataset.title || `Slide ${i + 1}`;

      jumpBtn.append(head, title);
      jumpBtn.addEventListener('click', () => {
        if (hidden) {
          hiddenSet.delete(key);
          saveHiddenSet();
          showToast('Restored slide and opened');
        }
        setActiveSlide(i, i > currentIndex ? 1 : -1, true, false);
        overviewDialog.close();
      });

      const foot = document.createElement('div');
      foot.className = 'thumb-foot';
      const status = document.createElement('span');
      status.textContent = hidden ? 'Skipped in deck' : (i === currentIndex ? 'Current slide' : 'Visible');

      const hideToggleBtn = document.createElement('button');
      hideToggleBtn.type = 'button';
      hideToggleBtn.className = 'thumb-hide-btn';
      hideToggleBtn.textContent = hidden ? 'Restore' : 'Hide';
      hideToggleBtn.setAttribute('aria-label', `${hidden ? 'Restore' : 'Hide'} ${slide.dataset.title || `Slide ${i + 1}`}`);
      hideToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleHideSlide(i);
      });

      foot.append(status, hideToggleBtn);
      card.append(jumpBtn, foot);
      frag.appendChild(card);
    });
    overviewGrid.replaceChildren(frag);
  }

  function populateReader(idx) {
    if (!readerBody) return;
    const slide = slides[idx];
    const vis = getVisibleIndices();
    const visPos = vis.indexOf(idx);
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
    h.textContent = `${visPos >= 0 ? visPos + 1 : idx + 1}/${vis.length}: ${title}`;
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
      if (!editMode && !overviewDialog?.open && !readerDialog?.open && !daySwitcher?.matches(':popover-open')) {
        viewport.classList.add('is-idle');
      }
    }, 3200);
  }

  prevBtn?.addEventListener('click', (e) => prevAction(e.shiftKey));
  nextBtn?.addEventListener('click', (e) => nextAction(e.shiftKey));
  revealAllBtn?.addEventListener('click', toggleRevealAll);
  hideBtn?.addEventListener('click', () => toggleHideSlide(currentIndex));
  editBtn?.addEventListener('click', () => setEditMode(!editMode));
  editDoneBtn?.addEventListener('click', () => setEditMode(false));
  editResetBtn?.addEventListener('click', resetCurrentSlideEdits);
  unhideAllBtn?.addEventListener('click', unhideAllSlides);

  // Live persist edits inside stage only when editMode is strictly active
  stageFrame?.addEventListener('input', () => {
    if (!editMode) return;
    if (editSavedStatus) editSavedStatus.textContent = 'Saving…';
    serializeSlideEdits(currentIndex);
  });

  // Click on slide canvas advances next unless in editMode, selecting text, or clicking link/button
  stageFrame?.addEventListener('click', (e) => {
    if (editMode) return;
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
    if (e.target && e.target.isContentEditable) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.target.blur();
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
      case 'Home': {
        e.preventDefault();
        const vis = getVisibleIndices();
        if (vis.length) setActiveSlide(vis[0], -1, true, false);
        break;
      }
      case 'End': {
        e.preventDefault();
        const vis = getVisibleIndices();
        if (vis.length) setActiveSlide(vis[vis.length - 1], 1, true, false);
        break;
      }
      case 'a':
      case 'A':
        e.preventDefault();
        toggleRevealAll();
        break;
      case 'h':
      case 'H':
        e.preventDefault();
        toggleHideSlide(currentIndex);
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

  // Touch swipe navigation (disabled while editing text cleanly)
  let touchStartX = 0;
  let touchStartY = 0;
  viewport?.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    resetIdle();
  }, { passive: true });

  viewport?.addEventListener('touchend', (e) => {
    if (editMode || e.changedTouches.length !== 1) return;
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
