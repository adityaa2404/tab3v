(function (local) {
  'use strict';

  // Keep one range in this tab. Month grid taps share the same request and data.
  var saved;
  var pending;
  var showCalendar;

  function readCalendar(url, force, get, show) {
    if (pending && pending.url === url) {
      pending.show = show;
      return;
    }
    if (!force && saved && saved.url === url && Date.now() - saved.at < 60000) {
      show(null, saved.reply, saved.at);
      return;
    }
    var request = { url: url, show: show };
    pending = request;
    get(url, false, function (error, reply) {
      if (pending !== request) { return; }
      pending = null;
      var at = Date.now();
      saved = !error && reply && reply.status === 'connected' && Array.isArray(reply.items) ?
        { url: url, reply: reply, at: at } : null;
      request.show(error, reply, at);
    });
  }

  local.google = function (status, list, from, to, month, selected, get, row, button, dateAt, timeAt, provider) {
    var calendar = typeof from === 'number';
    var tasks = provider === 'tasks';
    var name = calendar ? 'Google Calendar' : tasks ? 'Google Tasks' : 'Google Drive';
    var url = '/api/google/' + (calendar ? 'calendar?from=' + from + '&to=' + (month ? from + 42 * local.day : to) : tasks ? 'tasks' : 'drive');
    var label = document.createElement('span');
    var results = document.createElement('div');
    var refresh = button('Refresh', function () { update(true); });
    var messages = {
      disconnected: 'Connect in laptop Admin',
      reauthorize: 'Reconnect in laptop Admin',
      'private': 'Use HTTPS to see ' + (tasks ? 'tasks' : 'files')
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
    function task(item) {
      var detail = [item.completed ? 'Completed' : 'Open', item.due && 'Due ' + item.due, item.list];
      results.appendChild(row(item.name, detail.filter(Boolean).join(' · ')));
    }
    function show(error, reply, at) {
      if (!document.documentElement.contains(status)) { return; }
      var detail;
      refresh.disabled = false;
      results.textContent = '';
      marked.forEach(function (cell) { cell.className = cell.className.replace(' has-draft', ''); });
      marked = [];
      if (error || !reply || reply.status !== 'connected' || !Array.isArray(reply.items)) {
        detail = error || (reply && messages[reply.status]) || 'Unavailable';
      } else {
        reply.items.forEach(function (item) { if (item) { (calendar ? event : tasks ? task : file)(item); } });
        detail = calendar || tasks ? 'Read only' : 'App files';
        if (!reply.items.length) { detail = calendar ? 'No events' : tasks ? 'No tasks' : 'No shared files yet'; }
        if (reply.truncated) { detail += ' · Results limited'; }
        detail += ' · Updated ' + timeAt(at || Date.now());
      }
      label.textContent = name + ' · ' + detail + ' ';
    }
    function update(force) {
      refresh.disabled = true;
      label.textContent = name + ' · Checking… ';
      if (calendar) {
        readCalendar(url, force, get, show);
      } else {
        get(url, false, show);
      }
    }
    if (calendar) { showCalendar = show; }
    update(false);
  };
  local.google.reset = function () {
    saved = pending = null;
    if (showCalendar) { showCalendar('Pair tablet first'); }
    showCalendar = null;
  };
}(window.StudyDeckLocal));
