(function () {
  'use strict';

  function bindSwipe(surface, switchPanel, allowLinkSwipes) {
    var start = null;

    function reset() {
      start = null;
    }

    function directionTo(touch) {
      var dx = touch.clientX - start.x;
      var dy = touch.clientY - start.y;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        return dx < 0 ? 1 : -1;
      }
      return 0;
    }

    function hasSelection() {
      return window.getSelection && String(window.getSelection());
    }

    surface.addEventListener('touchstart', function (event) {
      var target = event.target;
      reset();
      while (target && target !== surface) {
        if ((/^(BUTTON|INPUT|SELECT|TEXTAREA|LABEL)$/.test(target.nodeName) && !target.swipeTile) ||
            (target.nodeName === 'A' && !allowLinkSwipes) || target.isContentEditable) {
          return;
        }
        target = target.parentNode;
      }
      if (event.touches.length === 1) {
        start = {
          x: event.touches[0].clientX,
          y: event.touches[0].clientY,
          identifier: event.touches[0].identifier
        };
      }
    }, false);

    surface.addEventListener('touchmove', function (event) {
      if (event.touches.length !== 1) {
        reset();
        return;
      }
      if (start && event.cancelable && directionTo(event.touches[0]) && !hasSelection()) {
        event.preventDefault();
      }
    }, false);

    surface.addEventListener('touchcancel', reset, false);
    surface.addEventListener('touchend', function (event) {
      var end = event.changedTouches[0];
      var direction = 0;
      if (start && end && end.identifier === start.identifier && event.touches.length === 0 && !hasSelection()) {
        direction = directionTo(end);
      }
      reset();
      if (direction && switchPanel(direction) && event.cancelable) {
        event.preventDefault();
      }
    }, false);
  }

  window.StudyDeck = { bindSwipe: bindSwipe };
}());
