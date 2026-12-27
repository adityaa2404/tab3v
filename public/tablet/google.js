(function (local) {
  'use strict';

  local.google = function (status, list, from, to, month, selected, get, row, button, dateAt, timeAt) {
    var calendar = typeof from === 'number';
    var name = calendar ? 'Google Calendar' : 'Google Drive';
    var url = '/api/google/' + (calendar ? 'calendar?from=' + from + '&to=' + (month ? from + 42 * local.day : to) : 'drive');
    var label = document.createElement('span');
    var results = document.createElement('div');
    var refresh = button('Refresh', update);
    var messages = {
      disconnected: 'Connect in laptop Admin',
      reauthorize: 'Reconnect in laptop Admin',
      'private': 'Use HTTPS to see files'
    };
    var marked = [];
    label.className = 'work-status';
    label.setAttribute('role', 'status');
    status.appendChild(label);
    status.appendChild(refresh);
    list.insertBefore(results, list.firstChild);

    function instant(value, allDay) {
      if (typeof value !== 'string') { return NaN; }
      return allDay ? Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8)) - 19800000 : Date.parse(value);
    }
    function event(item) {
      var start = instant(item.start, item.allDay);
      var end = instant(item.end, item.allDay);
      var stamp;
      var cell;
      var detail;
      if (!isFinite(start) || !isFinite(end)) { return; }
      if (month) {
        stamp = Math.max(from, Math.floor((start - from) / local.day) * local.day + from);
        while (stamp < end && stamp < from + 42 * local.day) {
          cell = status.parentNode.parentNode.parentNode.querySelector('button[aria-label^="' + dateAt(stamp) + '"]');
          if (cell && cell.className.indexOf('has-draft') === -1) {
            cell.className += ' has-draft';
            marked.push(cell);
          }
          stamp += local.day;
        }
        if (dateAt(start) > selected || dateAt(end - 1) < selected) { return; }
      }
      detail = item.allDay ? 'All day' : timeAt(start) + ' - ' + timeAt(end);
      if (item.location) { detail += ' · ' + item.location; }
      results.appendChild(row(item.name, dateAt(start) + ' · ' + detail + ' · Google Calendar'));
    }
    function file(item) {
      var open;
      if (typeof item.name !== 'string' || (from && item.name.toLowerCase().indexOf(from.toLowerCase()) === -1)) { return; }
      if (/^[A-Za-z0-9_-]+$/.test(item.id)) {
        open = button('Open in Drive', function () {
          window.open('https://drive.google.com/open?id=' + encodeURIComponent(item.id), '_blank', 'noopener,noreferrer');
        });
      }
      results.appendChild(row(item.name, 'Google Drive' + (item.modified ? ' · ' + item.modified.slice(0, 10) : ''), open));
    }
    function update() {
      refresh.disabled = true;
      label.textContent = name + ' · Checking… ';
      results.textContent = '';
      marked.forEach(function (cell) { cell.className = cell.className.replace(' has-draft', ''); });
      marked = [];
      get(url, false, function (error, reply) {
        var detail;
        refresh.disabled = false;
        if (!document.documentElement.contains(status)) { return; }
        if (error || !reply || reply.status !== 'connected' || !Array.isArray(reply.items)) {
          detail = error || (reply && messages[reply.status]) || 'Unavailable';
        } else {
          reply.items.forEach(function (item) { if (item) { (calendar ? event : file)(item); } });
          detail = calendar ? 'Read only' : 'App files';
          if (!reply.items.length) { detail = calendar ? 'No events' : 'No shared files yet'; }
          if (reply.truncated) { detail += ' · First 300 only'; }
          detail += ' · Updated ' + timeAt(Date.now());
        }
        label.textContent = name + ' · ' + detail + ' ';
      });
    }
    update();
  };
}(window.StudyDeckLocal));
