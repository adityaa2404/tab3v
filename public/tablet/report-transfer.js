(function () {
  'use strict';

  function status(output, state, message) {
    output.setAttribute('data-state', state);
    output.textContent = message;
  }

  function transfer(payload, output, callback) {
    var request;
    var timeout;
    var done = false;

    function finish(state, message) {
      if (done) {
        return;
      }
      done = true;
      window.clearTimeout(timeout);
      status(output, state, message);
      callback();
    }

    status(output, 'pending', 'Sending to the laptop…');
    try {
      request = new XMLHttpRequest();
      request.open('POST', '/api/compatibility/report', true);
      request.setRequestHeader('Content-Type', 'application/json');
      request.onreadystatechange = function () {
        var result;
        if (request.readyState !== 4 || done) {
          return;
        }
        if (!request.status) {
          finish('fail', 'Could not reach the laptop. Check Wi-Fi and the diagnostics server.');
          return;
        }
        try {
          result = JSON.parse(request.responseText);
        } catch (error) {
          result = null;
        }
        if (request.status === 200 && result && result.ok === true && typeof result.file === 'string') {
          finish('pass', 'Saved on laptop at ' + result.file + '.');
        } else {
          finish('fail', result && result.error && result.error.message ?
            result.error.message : 'Laptop did not save the report (HTTP ' + request.status + ').');
        }
      };
      timeout = window.setTimeout(function () {
        finish('fail', 'The laptop did not respond in time. Retry the transfer.');
        request.abort();
      }, 8000);
      request.send(JSON.stringify(payload));
    } catch (error) {
      finish('fail', 'Could not send the report. Check that the laptop is connected.');
    }
  }

  var send = document.getElementById('send-report');
  send.addEventListener('click', function () {
    var report = document.getElementById('report').value;
    var output = document.getElementById('report-transfer-status');
    if (!report.trim()) {
      status(output, 'fail', 'Paste a device report before sending.');
      return;
    }
    send.disabled = true;
    transfer({ kind: 'report', source: send.getAttribute('data-source'), report: report }, output, function () {
      send.disabled = false;
    });
  }, false);

  window.StudyDeckReports = { transfer: transfer, status: status };
}());
