(function () {
  'use strict';

  var preferenceKey = 'studydeck:display:v1';
  var defaults = {
    startup: 'menu', last: 'menu', format: '24', zone: 'ist', ambient: '0',
    seconds: true, date: true, period: true, flip: true
  };
  var enumOptions = {
    startup: ['menu', 'dashboard', 'last'], format: ['12', '24'],
    zone: ['ist', 'device'], ambient: ['0', '1', '5', '15']
  };
  var preferenceFields = ['startup', 'format', 'zone', 'ambient', 'seconds', 'date', 'period', 'flip'];
  var shell = get('deck-shell');
  var view = get('deck-view');
  var panels = view.querySelectorAll('[data-panel]');
  var overlay = get('deck-overlay');
  var header = get('deck-header');
  var footer = get('deck-footer');
  var headerFullscreen = get('header-fullscreen');
  var displayButton = get('open-display');
  var focusButton = get('focus-clock');
  var fullscreenButton = get('toggle-fullscreen');
  var clock = window.StudyDeck.createClock(get);
  var deviceLink = window.StudyDeck.createDeviceLink(get, function () { closeDialog(true); });
  var enterFullscreen = shell.requestFullscreen || shell.webkitRequestFullscreen || shell.webkitRequestFullScreen;
  var exitFullscreen = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
  var positions = [];
  var current = -1;
  var visible = 0;
  var clockIndex = indexOf('clock');
  var selectedDialog;
  var returnFocus;
  var clockTimeout;
  var ambientTimeout;
  var focused = false;
  var remaining = window.history.state && window.history.state.remaining || 0;
  var fullscreen = remaining > 0 && remaining <= 3;
  var nativeFullscreen = false;
  var nativeBack;
  var backHint = 0;
  var controlsVisible = false;
  var storageAvailable = true;
  var preferences = loadPreferences();
  var workspace;
  var navigationStart = window.performance && window.performance.timing && window.performance.timing.navigationStart;

  function get(id) {
    return document.getElementById(id);
  }

  function key(index) {
    return panels[index].getAttribute('data-panel');
  }

  function indexOf(name) {
    var i;
    for (i = 0; i < panels.length; i += 1) {
      if (key(i) === name) {
        return i;
      }
    }
    return -1;
  }

  function sanitize(candidate) {
    var clean = {};
    preferenceFields.forEach(function (name) {
      var value = candidate[name];
      var options = enumOptions[name];
      var accepted = options ? options.indexOf(value) >= 0 : typeof value === 'boolean';
      clean[name] = accepted ? value : defaults[name];
    });
    clean.last = indexOf(candidate.last) >= 0 ? candidate.last : defaults.last;
    clean.freeSeconds = candidate.freeSeconds !== false;
    return clean;
  }

  function loadPreferences() {
    try {
      return sanitize(JSON.parse(window.localStorage.getItem(preferenceKey)) || {});
    } catch (error) {
      storageAvailable = false;
      return sanitize({});
    }
  }

  function savePreferences() {
    try {
      window.localStorage.setItem(preferenceKey, JSON.stringify(preferences));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    return storageAvailable;
  }

  function pageHidden() {
    return document.hidden || document.webkitHidden;
  }

  function paintClock(tick) {
    var name = key(visible);
    var now = Date.now();
    window.clearTimeout(clockTimeout);
    if (!pageHidden()) {
      if (name === 'menu' || name === 'clock') {
        clock.render(now, preferences, name, tick);
      }
      workspace.tick(now, name, tick && preferences.flip);
      clockTimeout = window.setTimeout(function () { paintClock(true); }, 1000 - now % 1000);
    }
  }

  function showPanel(index, scrollTop) {
    if (visible !== index) {
      panels[visible].hidden = true;
      panels[index].hidden = false;
      visible = index;
    }
    workspace.enter(key(index));
    view.scrollTop = scrollTop;
    paintClock(false);
  }

  function chooseLaunch() {
    return preferences.startup === 'last' ? preferences.last : preferences.startup;
  }

  function selectedIndex() {
    var hash = window.location.hash.slice(1);
    var index = indexOf(hash);
    var initial;
    if (index >= 0) {
      return index;
    }
    initial = hash ? 'menu' : chooseLaunch();
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, '', '#' + initial);
    } else {
      window.location.replace('#' + initial);
    }
    return indexOf(initial);
  }

  function refreshAmbient() {
    window.clearTimeout(ambientTimeout);
    if (!focused && !selectedDialog && !pageHidden() && preferences.ambient !== '0' && !workspace.running()) {
      ambientTimeout = window.setTimeout(enterFocus, Number(preferences.ambient) * 60000);
    }
  }

  function activate() {
    var index = selectedIndex();
    var since = Date.now();
    var title;
    if (index === current) {
      return;
    }
    closeDialog(false);
    if (focused) {
      leaveFocus(false);
    }
    if (current >= 0) {
      positions[current] = view.scrollTop;
    }
    current = index;
    title = panels[index].getAttribute('data-title');
    document.title = index === 0 ? 'StudyDeck' : title + ' | StudyDeck';
    controlsVisible = false;
    showPanel(index, positions[index] || 0);
    renderChrome();
    get('navigation-timing').textContent = 'Latest panel DOM update ' + (Date.now() - since) + ' ms';
    if (preferences.startup === 'last' && preferences.last !== key(index)) {
      preferences.last = key(index);
      savePreferences();
    }
    refreshAmbient();
  }

  function move(direction) {
    var index;
    if (focused || selectedDialog) {
      return false;
    }
    index = (current + direction + panels.length) % panels.length;
    navigate(key(index));
    return true;
  }

  function renderChrome() {
    var immersive = focused || fullscreen;
    var onClock = visible === clockIndex;
    var fullscreenLabel = fullscreen ? 'Back (' + remaining + ' left)' : 'Fullscreen';
    get('page-title').textContent = visible === 0 ? 'StudyDeck' : panels[visible].getAttribute('data-title');
    shell.className = immersive ? 'deck-shell is-immersive' + (controlsVisible ? ' has-bars' : '') : 'deck-shell';
    get('immersive-name').textContent = panels[visible].getAttribute('data-title');
    get('immersive-name').hidden = !immersive || controlsVisible;
    header.className = onClock ? 'deck-header has-clock-tools' : 'deck-header';
    header.hidden = immersive && !controlsVisible;
    footer.hidden = !controlsVisible;
    displayButton.hidden = !onClock;
    get('clock-controls').hidden = !onClock;
    displayButton.setAttribute('aria-expanded', String(controlsVisible));
    headerFullscreen.setAttribute('aria-pressed', String(fullscreen));
    headerFullscreen.setAttribute('aria-label', fullscreenLabel);
    headerFullscreen.title = fullscreenLabel;
    get('header-fullscreen-label').textContent = fullscreenLabel;
    fullscreenButton.textContent = fullscreenLabel;
    focusButton.textContent = focused ? 'Exit distraction-free' : 'Distraction-free';
  }

  function toggleControls() {
    controlsVisible = !controlsVisible;
    if (!controlsVisible && (focused || fullscreen) && document.activeElement === displayButton) {
      displayButton.blur();
    }
    renderChrome();
  }

  function enterFocus() {
    if (focused || selectedDialog || pageHidden()) {
      return;
    }
    positions[current] = view.scrollTop;
    focused = true;
    controlsVisible = false;
    showPanel(clockIndex, 0);
    renderChrome();
    refreshAmbient();
  }

  function leaveFocus(restore) {
    focused = false;
    controlsVisible = false;
    showPanel(current, positions[current] || 0);
    renderChrome();
    refreshAmbient();
    if (restore && !fullscreen) {
      (visible === clockIndex ? displayButton : headerFullscreen).focus();
    }
  }

  function openDialog(id, first) {
    returnFocus = document.activeElement;
    selectedDialog = get(id);
    overlay.hidden = false;
    selectedDialog.hidden = false;
    overlay.scrollTop = 0;
    get(first).focus();
    hideBackground(true);
    refreshAmbient();
  }

  function closeDialog(restore) {
    if (!selectedDialog) {
      return;
    }
    if (selectedDialog.studyClose) { selectedDialog.studyClose(); }
    selectedDialog.hidden = true;
    selectedDialog = null;
    overlay.hidden = true;
    hideBackground(false);
    if (restore && returnFocus) {
      returnFocus.focus();
    }
    returnFocus = null;
    refreshAmbient();
  }

  function hideBackground(hidden) {
    [header, view, footer].forEach(function (region) {
      if (hidden) {
        region.setAttribute('aria-hidden', 'true');
      } else {
        region.removeAttribute('aria-hidden');
      }
    });
  }

  function openSettings() {
    preferenceFields.forEach(function (name) {
      var input = get('pref-' + name);
      if (input.type === 'checkbox') {
        input.checked = preferences[name];
      } else {
        input.value = preferences[name];
      }
    });
    get('settings-status').textContent = '';
    openDialog('settings-dialog', 'pref-startup');
  }

  function saveSettings(event) {
    var candidate = { last: key(current), freeSeconds: preferences.freeSeconds };
    event.preventDefault();
    preferenceFields.forEach(function (name) {
      var input = get('pref-' + name);
      candidate[name] = input.type === 'checkbox' ? input.checked : input.value;
    });
    preferences = sanitize(candidate);
    paintClock(false);
    if (savePreferences()) {
      closeDialog(true);
    } else {
      get('settings-status').textContent = 'Preferences applied for this session. This browser could not save them.';
    }
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement;
  }

  function syncFullscreen() {
    var active = fullscreenElement() === shell;
    // A lock can dismiss native fullscreen just before visibilitychange arrives.
    if (nativeFullscreen && !active && fullscreen && !pageHidden()) {
      nativeBack = window.setTimeout(function () {
        if (fullscreen && !pageHidden()) { window.history.back(); }
      }, 300);
    }
    nativeFullscreen = active;
    renderChrome();
  }

  function syncVisibility() {
    window.clearTimeout(nativeBack);
    nativeFullscreen = fullscreenElement() === shell;
    paintClock(false);
    refreshAmbient();
  }

  function navigate(name) {
    if (fullscreen) {
      window.history.replaceState(window.history.state, '', '#' + name);
      activate();
    } else {
      window.location.hash = name;
    }
  }

  function fullscreenBack(event) {
    var status = get('work-notice');
    if (!fullscreen || !event.state || typeof event.state.remaining !== 'number') { return; }
    var count = event.state.remaining;
    window.history.replaceState(count ? event.state : null, '', '#' + key(current));
    if (count >= remaining) { return; }
    remaining = count;
    window.clearTimeout(nativeBack);
    window.clearTimeout(backHint);
    if (remaining) {
      status.textContent = 'Press Back ' + (remaining === 2 ? 'twice' : 'once') + ' more to exit fullscreen';
      status.hidden = false;
      backHint = window.setTimeout(function () { status.hidden = true; }, 2400);
    } else {
      status.hidden = true;
      fullscreen = false;
      controlsVisible = false;
      if (fullscreenElement() === shell) { requestFullscreenChange(exitFullscreen, document); }
    }
    renderChrome();
  }

  function requestFullscreenChange(action, target) {
    var result;
    try {
      result = action.call(target);
      if (result && typeof result.then === 'function') {
        result.then(null, syncFullscreen);
      }
    } catch (error) {
      syncFullscreen();
    }
  }

  function enterNativeFullscreen() {
    var enabled = typeof document.fullscreenEnabled === 'boolean'
      ? document.fullscreenEnabled : document.webkitFullscreenEnabled !== false;
    if (enterFullscreen && exitFullscreen && enabled && fullscreenElement() !== shell) {
      window.clearTimeout(nativeBack);
      requestFullscreenChange(enterFullscreen, shell);
    }
  }

  function fullscreenTap() {
    if (fullscreen) { enterNativeFullscreen(); }
    toggleControls();
  }

  function toggleFullscreen() {
    if (fullscreen) { window.history.back(); return; }
    if (!window.history.pushState) { return; }
    // A finite, same-document stack. Panel changes replace the top entry.
    window.history.replaceState({ remaining: 0 }, '');
    for (remaining = 1; remaining <= 3; remaining += 1) {
      window.history.pushState({ remaining: remaining }, '');
    }
    remaining = 3;
    fullscreen = true;
    controlsVisible = false;
    enterNativeFullscreen();
    renderChrome();
  }

  function handleKey(event) {
    var code = event.keyCode;
    var controls;
    var first;
    var last;
    if (selectedDialog) {
      if (code === 27) {
        closeDialog(true);
        event.preventDefault();
      } else if (code === 9) {
        controls = selectedDialog.querySelectorAll('a, button, select, input, textarea');
        first = controls[0];
        last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          last.focus();
          event.preventDefault();
        } else if (!event.shiftKey && document.activeElement === last) {
          first.focus();
          event.preventDefault();
        }
      }
      return;
    }
    if (fullscreen && (code === 27 || code === 166 || (code === 37 && event.altKey))) {
      if (!event.repeat) { window.history.back(); }
      event.preventDefault();
    } else if (focused && code === 27) {
      leaveFocus(true);
      event.preventDefault();

    } else if ((focused || fullscreen) && !controlsVisible && code === 9) {
      toggleControls();
      headerFullscreen.focus();
      event.preventDefault();
    } else if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.nodeName) && !event.target.isContentEditable) {
      if ((code === 37 && move(-1)) || (code === 39 && move(1))) {
        event.preventDefault();
      }
    }
  }

  function bindHeaderNavigation(id, direction) {
    var control = get(id);
    // Chrome can drop the synthetic click on the first tap after a swipe.
    control.addEventListener('touchend', function (event) {
      var end = event.changedTouches[0];
      if (event.cancelable && !event.touches.length && end &&
          control.contains(document.elementFromPoint(end.clientX, end.clientY))) {
        event.preventDefault();
        if (direction) { move(direction); } else { navigate('menu'); }
      }
    }, false);
    if (direction) {
      control.addEventListener('click', function () { move(direction); }, false);
    }
  }
  bindHeaderNavigation('previous-panel', -1);
  bindHeaderNavigation('next-panel', 1);
  bindHeaderNavigation('home-link');
  headerFullscreen.addEventListener('click', toggleFullscreen, false);
  displayButton.addEventListener('click', toggleControls, false);
  get('immersive-name').addEventListener('click', fullscreenTap, false);
  window.StudyDeck.bindSwipe(view, move, true);
  view.addEventListener('click', function (event) {
    var target = event.target;
    if (!focused && !fullscreen) {
      return;
    }
    while (target && target !== view) {
      if (/^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL)$/.test(target.nodeName) || target.isContentEditable) {
        return;
      }
      target = target.parentNode;
    }
    fullscreenTap();
  }, true);
  document.addEventListener('keydown', function () { document.body.className = 'deck keyboard'; }, true);
  ['touchstart', 'mousedown'].forEach(function (type) {
    document.addEventListener(type, function () { document.body.className = 'deck'; }, true);
  });
  window.addEventListener('popstate', fullscreenBack, false);
  shell.addEventListener('click', function (event) {
    var link = event.target;
    if (!fullscreen) { return; }
    while (link && link !== shell && link.nodeName !== 'A') { link = link.parentNode; }
    if (link && link.hash && indexOf(link.hash.slice(1)) >= 0) {
      event.preventDefault();
      navigate(link.hash.slice(1));
    }
  }, false);
  window.addEventListener('hashchange', activate, false);
  document.addEventListener('keydown', handleKey, false);
  ['click', 'touchstart', 'keydown', 'wheel'].forEach(function (name) {
    document.addEventListener(name, refreshAmbient, false);
  });
  document.addEventListener('visibilitychange', syncVisibility, false);
  document.addEventListener('webkitvisibilitychange', syncVisibility, false);
  window.addEventListener('pageshow', syncVisibility, false);

  get('open-settings').addEventListener('click', openSettings, false);
  get('preferences').addEventListener('submit', saveSettings, false);
  get('cancel-settings').addEventListener('click', function () { closeDialog(true); }, false);
  get('open-management').addEventListener('click', function () {
    get('local-storage-status').textContent = storageAvailable ? 'Display preferences use local browser storage.' : 'Local preference storage is unavailable.';
    openDialog('management-dialog', 'close-management');
  }, false);
  get('close-management').addEventListener('click', function () { closeDialog(true); }, false);
  get('open-device').addEventListener('click', function () {
    openDialog('device-dialog', 'close-device');
  }, false);
  get('close-device').addEventListener('click', function () { closeDialog(true); }, false);
  overlay.addEventListener('click', function (event) { if (event.target === overlay) { closeDialog(true); } }, false);

  get('toggle-format').addEventListener('click', function () {
    preferences.format = preferences.format === '12' ? '24' : '12';
    savePreferences();
    paintClock(false);
  }, false);
  get('toggle-seconds').addEventListener('click', function () {
    preferences.seconds = !preferences.seconds;
    savePreferences();
    paintClock(false);
  }, false);
  get('toggle-flip').addEventListener('click', function () {
    preferences.flip = !preferences.flip;
    savePreferences();
    paintClock(false);
  }, false);
  focusButton.addEventListener('click', function () {
    if (focused) {
      leaveFocus(true);
    } else {
      enterFocus();
    }
  }, false);
  fullscreenButton.addEventListener('click', toggleFullscreen, false);
  document.addEventListener('fullscreenchange', syncFullscreen, false);
  document.addEventListener('webkitfullscreenchange', syncFullscreen, false);
  document.addEventListener('fullscreenerror', syncFullscreen, false);
  document.addEventListener('webkitfullscreenerror', syncFullscreen, false);

  workspace = window.StudyDeckLocal.createWorkspace({
    get: get, open: openDialog, close: function () { closeDialog(true); }, fullscreen: toggleFullscreen,
    navigate: navigate, freeSeconds: function (toggle) {
      if (toggle) { preferences.freeSeconds = !preferences.freeSeconds; savePreferences(); }
      return preferences.freeSeconds;
    }
  });
  activate();
  deviceLink.checkPairing();
  get('startup-timing').textContent = navigationStart ? 'Console ready after ' + (Date.now() - navigationStart) + ' ms' : 'Startup timing unavailable';
}());
