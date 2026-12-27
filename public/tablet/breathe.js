(function (local) {
  'use strict';

  var styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = '/tablet/breathe.css';
  document.head.appendChild(styles);

  local.breathe = function (shell) {
    var dialog = document.createElement('section');
    var start = Date.now();
    var length;
    var size;
    var interval;
    var audio;
    var guide;
    var ring;
    var mute;
    var counter;
    var end;
    dialog.className = 'deck-dialog breathe';
    dialog.id = 'breath-guide';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Breathing break');
    dialog.innerHTML = '<h2>Breathing break</h2>' +
      '<label>Duration <select class="work-select" id="breath-length">' +
      '<option value="1">1 minute</option><option value="3">3 minutes</option>' +
      '<option value="5">5 minutes</option><option value="10">10 minutes</option></select></label><div class="breath-orbit"><i></i>' +
      '<strong aria-live="polite"></strong><span></span></div>' +
      '<button class="deck-button" id="breath-audio">Mute music</button> ' +
      '<button class="deck-button primary-button" id="breath-end">End break</button>';
    ring = dialog.querySelector('i');
    guide = dialog.querySelector('strong');
    counter = dialog.querySelector('span');
    mute = dialog.querySelector('#breath-audio');
    end = dialog.querySelector('#breath-end');

    size = dialog.querySelector('#breath-length');
    size.addEventListener('change', function () {
      length = Number(size.value);
      update();
    }, false);
    length = Number(size.value);

    function clock(seconds) {
      return (seconds < 600 ? '0' : '') + Math.floor(seconds / 60) + ':' +
        (seconds % 60 < 10 ? '0' : '') + seconds % 60;
    }
    function stop() {
      window.clearInterval(interval);
      if (audio) { audio.loop = false; audio.pause(); }
    }
    function onVisibility() {
      if (document.hidden) { shell.close(); }
    }
    function update() {
      var elapsed = Math.max(0, Date.now() - start);
      var phase = elapsed % 10000;
      var seconds = Math.ceil((length * 60000 - elapsed) / 1000);
      var cue = phase < 4000 ? 'Breathe in' : 'Breathe out';
      if (seconds <= 0) {
        stop();
        guide.textContent = 'Complete';
        counter.textContent = clock(length * 60);
        size.disabled = true;
        mute.hidden = true;
        end.textContent = 'Done';
        end.focus();
        return;
      }
      if (guide.textContent !== cue) {
        guide.textContent = cue;
        ring.className = phase < 4000 ? 'expand' : '';
      }
      counter.textContent = clock(seconds);
    }
    function unavailable() {
      mute.textContent = 'Music unavailable';
      mute.disabled = true;
    }
    dialog.studyClose = function () {
      stop();
      window.removeEventListener('pagehide', shell.close, false);
      document.removeEventListener('visibilitychange', onVisibility, false);
      dialog.parentNode.removeChild(dialog);
    };
    shell.get('deck-overlay').appendChild(dialog);
    end.addEventListener('click', shell.close, false);
    window.addEventListener('pagehide', shell.close, false);
    document.addEventListener('visibilitychange', onVisibility, false);
    mute.addEventListener('click', function () {
      audio.muted = !audio.muted;
      mute.textContent = audio.muted ? 'Unmute music' : 'Mute music';
    }, false);
    shell.open('breath-guide', 'breath-end');
    interval = window.setInterval(update, 250);
    window.setTimeout(function () { if (!dialog.hidden) { update(); } }, 40);
    try {
      audio = new window.Audio('/tablet/breathe.mp3');
      audio.loop = true;
      audio.onerror = unavailable;
      var playback = audio.play();
      if (playback && playback['catch']) { playback['catch'](unavailable); }
    } catch (error) { unavailable(); }
  };
}(window.StudyDeckLocal));
