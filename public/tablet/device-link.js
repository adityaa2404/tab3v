(function () {
  'use strict';

  function request(path, body, csrf, finish) {
    var xhr;
    var timeout;
    var done = false;

    function complete(status, result) {
      if (done) {
        return;
      }
      done = true;
      window.clearTimeout(timeout);
      finish(status, result);
    }

    try {
      xhr = new XMLHttpRequest();
      xhr.open(body === null ? 'GET' : 'POST', path, true);
      if (body !== null) {
        xhr.setRequestHeader('Content-Type', 'application/json');
      }
      if (csrf) {
        xhr.setRequestHeader('X-StudyDeck-CSRF', csrf);
      }
      xhr.onreadystatechange = function () {
        var result;
        if (xhr.readyState === 4 && !done) {
          try {
            result = JSON.parse(xhr.responseText);
          } catch (error) {
            result = null;
          }
          complete(xhr.status, result);
        }
      };
      timeout = window.setTimeout(function () {
        complete(0, null);
        xhr.abort();
      }, 10000);
      xhr.send(body === null ? null : JSON.stringify(body));
    } catch (error) {
      complete(0, null);
    }
  }

  function createDeviceLink(get, closeDialog) {
    var form = get('device-pair-form');
    var code = get('device-code');
    var label = get('device-label');
    var message = get('device-message');
    var submit = get('device-pair');
    var unpair = get('device-unpair');
    var refresh = get('device-refresh');
    var control = get('open-device');
    var status = get('device-status');
    var session = null;
    var loading = false;
    var lastStatus = 'Checking pairing';

    function setLoading(next) {
      loading = next;
      submit.disabled = next;
      refresh.disabled = next;
      unpair.disabled = next;
    }

    function displaySession() {
      status.textContent = lastStatus;
      control.textContent = session ? 'Paired tablet' : 'Pair tablet';
      form.hidden = !!session;
      unpair.hidden = !session;
      unpair.textContent = 'Unpair tablet';
    }

    function friendly(statusCode, result) {
      if (result && result.error && typeof result.error.message === 'string') {
        return result.error.message;
      }
      return statusCode ? 'StudyDeck pairing is unavailable.' : 'The laptop could not be reached. Check the Wi-Fi connection.';
    }

    function checkPairing(detail) {
      if (loading) {
        return;
      }
      setLoading(true);
      request('/api/bootstrap', null, null, function (reply, result) {
        session = reply === 200 && result && typeof result.csrf === 'string' ? result : null;
        lastStatus = 'Cloud unavailable';
        if (session) {
          lastStatus = 'Paired';
        } else if (reply === 401) {
          lastStatus = 'Not paired';
        } else if (result && result.error && result.error.code === 'CLOUD_SETUP_REQUIRED') {
          lastStatus = 'Cloud setup required';
        }
        if (session) {
          message.textContent = 'Paired as ' + session.deviceLabel + '.';
        } else if (reply === 401) {
          message.textContent = 'Generate a one-time code in StudyDeck Admin on the laptop.';
        } else {
          message.textContent = (detail || '') + friendly(reply, result);
        }
        displaySession();
        setLoading(false);
      });
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (loading) {
        return;
      }
      setLoading(true);
      message.textContent = 'Pairing tablet…';
      request('/api/device/pair', { code: code.value, label: label.value }, null, function (reply, result) {
        setLoading(false);
        if (reply === 201 && result && result.ok === true) {
          code.value = '';
          checkPairing('Pairing was accepted. ');
        } else {
          message.textContent = friendly(reply, result);
        }
      });
    }, false);
    get('device-dialog').studyClose = function () {
      if (session && unpair.textContent === 'Confirm unpair') {
        unpair.textContent = 'Unpair tablet';
        message.textContent = 'Paired as ' + session.deviceLabel + '.';
      }
    };
    unpair.addEventListener('click', function () {
      if (!session || loading) { return; }
      if (unpair.textContent !== 'Confirm unpair') {
        unpair.textContent = 'Confirm unpair';
        message.textContent = 'Unpair this tablet? You will need a new code to reconnect.';
        return;
      }
      unpair.textContent = 'Unpair tablet';
      setLoading(true);
      request('/api/device/logout', {}, session.csrf, function (reply, result) {
        setLoading(false);
        if (reply === 200 || reply === 401) {
          session = null;
          if (window.StudyDeckLocal.google) { window.StudyDeckLocal.google.reset(); }
          lastStatus = 'Not paired';
          message.textContent = 'Tablet unpaired.';
          displaySession();
          closeDialog();
        } else {
          message.textContent = friendly(reply, result);
        }
      });
    }, false);
    refresh.addEventListener('click', function () { checkPairing(); }, false);
    window.addEventListener('online', function () { checkPairing(); }, false);
    return { checkPairing: checkPairing };
  }

  window.StudyDeck.createDeviceLink = createDeviceLink;
}());
