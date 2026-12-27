(function () {
  'use strict';

  var databaseName = 'studydeck-compatibility';
  var storeName = 'records';
  var probeKey = 'probe';
  var reopenKey = 'reopen';
  var localPrefix = databaseName + ':';
  var webkitIDB;
  var database;
  var databaseAccessError;
  var perf = window.performance;
  var startup = perf && perf.timing && perf.timing.navigationStart;
  var ready = startup ? Date.now() - startup + ' ms' : 'navigation timing unavailable';
  var report = {};
  var reportOrder = [
    'IndexedDB', 'localStorage', 'Storage mode', 'IndexedDB record', 'localStorage record',
    'JSON XHR', 'Binary XHR', 'Touch', 'Timer', 'Audio'
  ];
  var dbPassed = false;
  var localPassed = false;
  var page = 0;
  var switchedLeft = false;
  var switchedRight = false;
  var touchSupported = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  var audio = document.createElement('audio');
  var audioTimeout;
  var monitoringAudio = false;
  var readingInitialRecords = true;
  var busy = false;
  var checksRunning = false;
  var inspecting = false;
  var sendingStorage = false;
  var storageSnapshot;
  var diagnosticKeys = [probeKey, reopenKey];
  var transfer = window.StudyDeckReports;

  try {
    database = window.indexedDB;
    if (!database) {
      database = window.webkitIndexedDB;
      webkitIDB = !!database;
    }
  } catch (error) {
    databaseAccessError = describe(error);
  }

  function element(id) {
    return document.getElementById(id);
  }

  function describe(error) {
    var name = error && error.name;
    var code = error && error.code;
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014) {
      return 'storage quota exceeded' + (name ? ' (' + name + ')' : '');
    }
    return name || (code ? 'error code ' + code : 'unavailable');
  }

  function updateReport() {
    var lines = [
      'StudyDeck M0 compatibility',
      'Browser: ' + navigator.userAgent,
      'Viewport: ' + document.documentElement.clientWidth + ' x ' + document.documentElement.clientHeight + ' CSS px',
      'Pixel ratio: ' + (window.devicePixelRatio || 'unreported'),
      'Ready after navigation: ' + ready,
      'Page: ' + window.location.protocol,
      'Touch API: ' + (touchSupported ? 'detected' : 'not detected')
    ];
    var i;
    for (i = 0; i < reportOrder.length; i += 1) {
      lines.push(reportOrder[i] + ': ' + (report[reportOrder[i]] || 'Waiting'));
    }
    element('report').value = lines.join('\n');
  }

  function show(id, label, state, message) {
    var output = element(id);
    output.textContent = message;
    output.setAttribute('data-state', state);
    report[label] = message;
    updateReport();
  }

  function indexedRecord(mode, action, callback) {
    var request;
    var db;
    var transaction;
    var value;
    var problem;
    var done = false;
    var timeout;

    function finish(error) {
      if (done) {
        return;
      }
      done = true;
      window.clearTimeout(timeout);
      if (db) {
        db.close();
      }
      callback(error, value);
    }

    if (!database) {
      finish(databaseAccessError || 'API unavailable');
      return;
    }

    timeout = window.setTimeout(function () {
      if (transaction) {
        try {
          transaction.abort();
        } catch (error) {
          // The transaction may have just finished.
        }
      }
      finish('operation timed out');
    }, 5000);

    try {
      request = database.open(databaseName, 1);
    } catch (error) {
      finish(describe(error));
      return;
    }

    request.onblocked = function () {
      finish('database upgrade blocked by another tab');
    };
    request.onerror = function () {
      finish(describe(request.error));
    };
    request.onupgradeneeded = function () {
      if (done) {
        request.transaction.abort();
        return;
      }
      request.result.createObjectStore(storeName);
    };
    request.onsuccess = function () {
      db = request.result;
      if (done) {
        db.close();
        return;
      }
      try {
        transaction = db.transaction([storeName], mode);
        transaction.oncomplete = function () {
          finish(problem);
        };
        transaction.onerror = function (event) {
          problem = describe(event.target.error || transaction.error);
        };
        transaction.onabort = function () {
          finish(problem || describe(transaction.error));
        };
        action(transaction.objectStore(storeName), function (result, error) {
          value = result;
          problem = error;
        });
      } catch (error) {
        finish(describe(error));
      }
    };
  }

  function checkIndexedDB(callback) {
    indexedRecord('readwrite', function (store, result) {
      var marker = Date.now();
      var check;
      store.put({ savedAt: marker }, probeKey);
      check = store.get(probeKey);
      check.onsuccess = function () {
        var matches = check.result && check.result.savedAt === marker;
        var deleted;
        store['delete'](probeKey);
        deleted = store.get(probeKey);
        deleted.onsuccess = function () {
          result(null, matches && deleted.result === undefined ? null : 'test record mismatch');
        };
      };
    }, callback);
  }

  function checkLocalStorage() {
    var storage = window.localStorage;
    var key = localPrefix + probeKey;
    var marker = String(Date.now());
    var matches;
    storage.setItem(key, marker);
    matches = storage.getItem(key) === marker;
    storage.removeItem(key);
    return matches && storage.getItem(key) === null;
  }

  function xhr(path, binary, callback) {
    var request;
    var timeout;
    var started = Date.now();
    var done = false;

    function finish(error, value) {
      if (done) {
        return;
      }
      done = true;
      window.clearTimeout(timeout);
      callback(error, value, Date.now() - started);
    }

    try {
      request = new XMLHttpRequest();
      request.open('GET', path + '?t=' + started, true);
      if (binary) {
        request.responseType = 'arraybuffer';
        if (request.responseType !== 'arraybuffer') {
          finish('arraybuffer response unavailable');
          return;
        }
      }
      request.onreadystatechange = function () {
        var value;
        if (request.readyState !== 4 || done) {
          return;
        }
        if (request.status !== 200) {
          finish(request.status ? 'HTTP ' + request.status : 'network request failed');
          return;
        }
        try {
          value = binary ? new Uint8Array(request.response) : JSON.parse(request.responseText);
        } catch (error) {
          finish(describe(error));
          return;
        }
        finish(null, value);
      };
      timeout = window.setTimeout(function () {
        finish('request timed out');
        request.abort();
      }, 5000);
      request.send(null);
    } catch (error) {
      finish(describe(error));
    }
  }

  function runChecks() {
    var pending = 3;
    var localError;
    var mode;

    function completeCheck() {
      pending -= 1;
      if (pending === 0) {
        checksRunning = false;
        inspectStorage();
      }
    }

    checksRunning = true;
    refreshRecordControls();
    show('indexeddb', 'IndexedDB', 'pending', 'Checking');
    show('json-xhr', 'JSON XHR', 'pending', 'Checking');
    show('binary-xhr', 'Binary XHR', 'pending', 'Checking');
    show('storage-mode', 'Storage mode', 'pending', 'Checking');
    try {
      localPassed = checkLocalStorage();
      localError = localPassed ? null : 'test record mismatch';
    } catch (error) {
      localPassed = false;
      localError = describe(error);
    }
    show('local-storage', 'localStorage', localPassed ? 'pass' : 'fail',
      localPassed ? 'Passed (write, read, delete)' : 'Failed: ' + localError);
    checkIndexedDB(function (error) {
      dbPassed = !error;
      show('indexeddb', 'IndexedDB', dbPassed ? 'pass' : 'fail',
        dbPassed ? 'Passed (committed write, read, delete' + (webkitIDB ? '; WebKit API)' : ')') : 'Failed: ' + error);
      mode = dbPassed ? 'IndexedDB available' : 'localStorage fallback candidate';
      if (!dbPassed && !localPassed) {
        mode = 'Online-only required; browser storage unavailable';
      }
      show('storage-mode', 'Storage mode', dbPassed || localPassed ? 'pass' : 'fail', mode);
      completeCheck();
    });
    xhr('/api/health', false, function (error, value, elapsed) {
      var passed = !error && value && value.ok === true;
      show('json-xhr', 'JSON XHR', passed ? 'pass' : 'fail',
        passed ? 'Passed (HTTP 200, ' + elapsed + ' ms)' : 'Failed: ' + (error || 'unexpected JSON'));
      completeCheck();
    });
    xhr('/api/compatibility/binary', true, function (error, value, elapsed) {
      var expected = [0, 1, 2, 127, 128, 253, 254, 255];
      var passed = !error && value.length === expected.length && expected.every(function (byte, index) {
        return value[index] === byte;
      });
      show('binary-xhr', 'Binary XHR', passed ? 'pass' : 'fail',
        passed ? 'Passed (8 bytes verified, ' + elapsed + ' ms)' : 'Failed: ' + (error || 'unexpected bytes'));
      completeCheck();
    });
  }

  function refreshRecordControls() {
    var disabled = readingInitialRecords || checksRunning || busy || inspecting;
    element('run-checks').disabled = disabled;
    element('save-records').disabled = disabled || !(dbPassed || localPassed);
    element('delete-records').disabled = disabled;
    element('refresh-inspector').disabled = disabled;
    element('export-records').disabled = disabled || !storageSnapshot;
    element('transfer-records').disabled = disabled || !storageSnapshot || sendingStorage;
  }

  function showRecord(id, label, operation, error, record) {
    var valid = record && typeof record.savedAt === 'number' && Math.abs(record.savedAt) <= 8640000000000000;
    var message;
    if (error || (record && !valid)) {
      show(id, label, 'fail', 'Failed: ' + (error || 'invalid test record'));
      return;
    }
    if (operation === 'delete') {
      message = 'Deleted';
    } else if (valid) {
      message = (operation === 'save' ? 'Saved at ' : 'Found on page load (saved at ') +
        new Date(record.savedAt).toISOString() + (operation === 'save' ? '' : ')');
    } else {
      message = 'No test record found on page load';
    }
    show(id, label, valid || operation === 'delete' ? 'pass' : 'pending', message);
  }

  function records(operation) {
    var record = { savedAt: Date.now() };
    var key = localPrefix + reopenKey;
    var storage;
    var raw;
    var stored;
    var localError;
    busy = true;
    refreshRecordControls();
    try {
      storage = window.localStorage;
      if (operation === 'save') {
        storage.setItem(key, JSON.stringify(record));
      }
      if (operation === 'delete') {
        storage.removeItem(key);
      }
      raw = storage.getItem(key);
      stored = raw === null ? null : JSON.parse(raw);
      if ((operation === 'save' && (!stored || stored.savedAt !== record.savedAt)) ||
          (operation === 'delete' && raw !== null)) {
        localError = 'test record mismatch';
      }
    } catch (error) {
      localError = describe(error);
    }
    showRecord('local-record', 'localStorage record', operation, localError, stored);
    indexedRecord(operation === 'load' ? 'readonly' : 'readwrite', function (store, result) {
      var get;
      if (operation === 'save') {
        store.put(record, reopenKey);
      }
      if (operation === 'delete') {
        store['delete'](reopenKey);
      }
      get = store.get(reopenKey);
      get.onsuccess = function () {
        var value = get.result;
        var error = (operation === 'save' && (!value || value.savedAt !== record.savedAt)) ||
          (operation === 'delete' && value !== undefined);
        result(value, error ? 'test record mismatch' : null);
      };
    }, function (error, value) {
      showRecord('indexeddb-record', 'IndexedDB record', operation, error, value);
      readingInitialRecords = false;
      busy = false;
      inspectStorage();
    });
  }

  function inspectedRecord(key, value, textStorage) {
    var record = { key: key, present: value !== undefined, value: null, approximateBytes: 0 };
    var serialized;
    if (!record.present) {
      return record;
    }
    try {
      serialized = textStorage ? value : JSON.stringify(value);
      record.approximateBytes = (key.length + serialized.length) * 2;
    } catch (error) {
      record.approximateBytes = null;
      record.error = 'Value cannot be represented as JSON.';
      return record;
    }
    try {
      record.value = JSON.parse(serialized);
    } catch (error) {
      record.value = serialized;
    }
    return record;
  }

  function storageDetails(details, entries, error, persistence) {
    var bytes = 0;
    var i;
    for (i = 0; i < entries.length && bytes !== null; i += 1) {
      bytes = entries[i].approximateBytes === null ? null : bytes + entries[i].approximateBytes;
    }
    details.approximateBytes = error ? null : bytes;
    details.persistenceResult = persistence;
    details.readError = error || null;
    details.records = entries;
    return details;
  }

  function inspectStorage() {
    var localKeys = [localPrefix + probeKey, localPrefix + reopenKey];
    var localEntries = [];
    var localError;
    var storage;
    if (readingInitialRecords || checksRunning || busy || inspecting) {
      refreshRecordControls();
      return;
    }
    inspecting = true;
    refreshRecordControls();
    try {
      storage = window.localStorage;
      localKeys.forEach(function (key) {
        var raw = storage.getItem(key);
        localEntries.push(inspectedRecord(key, raw === null ? undefined : raw, true));
      });
    } catch (error) {
      localError = describe(error);
    }
    indexedRecord('readonly', function (store, result) {
      var entries = [];
      diagnosticKeys.forEach(function (key, index) {
        var get = store.get(key);
        get.onsuccess = function () {
          entries[index] = inspectedRecord(key, get.result, false);
        };
      });
      result(entries);
    }, function (error, entries) {
      var idb = storageDetails({
        database: databaseName,
        objectStore: storeName,
        diagnosticKeys: diagnosticKeys
      }, error ? [] : entries, error, report['IndexedDB record']);
      var local = storageDetails({ diagnosticKeys: localKeys }, localEntries, localError, report['localStorage record']);
      storageSnapshot = { capturedAt: new Date().toISOString(), indexedDB: idb, localStorage: local };
      element('inspect-indexeddb').textContent = JSON.stringify(idb, null, 2);
      element('inspect-local-storage').textContent = JSON.stringify(local, null, 2);
      inspecting = false;
      refreshRecordControls();
    });
  }

  function startDownload(json) {
    var urls = window.URL || window.webkitURL;
    var link = document.createElement('a');
    var url;
    if (!window.Blob || !urls || !urls.createObjectURL || !('download' in link)) {
      return false;
    }
    try {
      url = urls.createObjectURL(new window.Blob([json], { type: 'application/json' }));
      link.href = url;
      link.download = 'tablet-diagnostic-records.json';
      document.body.appendChild(link);
      link.click();
      return true;
    } catch (error) {
      return false;
    } finally {
      if (link.parentNode) {
        link.parentNode.removeChild(link);
      }
      if (url) {
        window.setTimeout(function () { urls.revokeObjectURL(url); }, 1000);
      }
    }
  }

  function exportStorage() {
    var json = JSON.stringify(storageSnapshot, null, 2) + '\n';
    var output = element('storage-transfer-status');
    element('storage-export').value = json;
    element('storage-export-container').className = '';
    if (startDownload(json)) {
      transfer.status(output, 'pass', 'JSON export started. You can also copy the JSON below.');
    } else {
      transfer.status(output, 'pass', 'JSON ready to copy below.');
      element('storage-export').focus();
      element('storage-export').select();
    }
  }

  function transferStorage() {
    sendingStorage = true;
    refreshRecordControls();
    transfer.transfer({ kind: 'storage', storage: storageSnapshot }, element('storage-transfer-status'), function () {
      sendingStorage = false;
      refreshRecordControls();
    });
  }

  function switchPanel(direction) {
    var next = page + direction;
    if (next < 0 || next > 1) {
      return false;
    }
    page = next;
    element('swipe-first').className = page === 0 ? 'swipe-panel' : 'swipe-panel is-hidden';
    element('swipe-second').className = page === 1 ? 'swipe-panel' : 'swipe-panel is-hidden';
    element('swipe-prev').disabled = page === 0;
    element('swipe-next').disabled = page === 1;
    return true;
  }

  function testSwipe(direction) {
    var started = Date.now();
    if (!switchPanel(direction)) {
      return false;
    }
    switchedLeft = switchedLeft || direction === 1;
    switchedRight = switchedRight || direction === -1;
    show('touch-result', 'Touch', switchedLeft && switchedRight ? 'pass' : 'pending',
      'Left: ' + (switchedLeft ? 'passed' : 'waiting') + ', right: ' + (switchedRight ? 'passed' : 'waiting') +
      '. Latest DOM switch: ' + (Date.now() - started) + ' ms.');
    return true;
  }

  function testTimer() {
    var button = element('start-timer');
    var start = Date.now();
    var deadline = start + 5000;
    var hasMonotonic = perf && typeof perf.now === 'function';
    var monotonicStart = hasMonotonic ? perf.now() : 0;
    var ticker;
    button.disabled = true;
    show('timer-result', 'Timer', 'pending', 'Running: 5 s remaining');
    ticker = window.setInterval(function () {
      var now = Date.now();
      var elapsed = now - start;
      var lateness = now - deadline;
      var monotonicDelta = hasMonotonic ? Math.round(Math.abs(perf.now() - monotonicStart - elapsed)) : 0;
      var passed;
      if (lateness < 0 && elapsed >= 0 && monotonicDelta <= 1000) {
        show('timer-result', 'Timer', 'pending', 'Running: ' + Math.ceil(-lateness / 1000) + ' s remaining');
        return;
      }
      window.clearInterval(ticker);
      button.disabled = false;
      passed = lateness >= 0 && lateness <= 1000 && monotonicDelta <= 1000;
      show('timer-result', 'Timer', passed ? 'pass' : 'fail',
        (passed ? 'Passed: ' : 'Outside 1 s tolerance: ') + elapsed + ' ms elapsed (target 5000 ms)' +
        (hasMonotonic ? ', wall vs monotonic difference ' + monotonicDelta + ' ms' : ', wall clock only'));
    }, 100);
  }

  function finishAudio(error) {
    if (!monitoringAudio) {
      return;
    }
    monitoringAudio = false;
    window.clearTimeout(audioTimeout);
    element('play-tone').disabled = false;
    element('heard-tone').disabled = !!error;
    show('audio-result', 'Audio', error ? 'fail' : 'pending',
      error ? 'Failed: ' + error : 'Playback finished. Confirm if you heard the tone.');
  }

  function playAudio() {
    var playback;
    element('play-tone').disabled = true;
    element('heard-tone').disabled = true;
    monitoringAudio = true;
    show('audio-result', 'Audio', 'pending', 'Playing test tone');
    audioTimeout = window.setTimeout(function () {
      finishAudio('playback did not finish');
    }, 5000);
    try {
      audio.src = '/tablet/tone.wav';
      playback = audio.play();
      if (playback && typeof playback.then === 'function') {
        playback.then(null, function (error) {
          finishAudio(describe(error));
        });
      }
    } catch (error) {
      finishAudio(describe(error));
    }
  }

  element('run-checks').addEventListener('click', runChecks, false);
  element('save-records').addEventListener('click', function () { records('save'); }, false);
  element('delete-records').addEventListener('click', function () { records('delete'); }, false);
  element('refresh-inspector').addEventListener('click', inspectStorage, false);
  element('export-records').addEventListener('click', exportStorage, false);
  element('transfer-records').addEventListener('click', transferStorage, false);
  element('swipe-prev').addEventListener('click', function () { switchPanel(-1); }, false);
  element('swipe-next').addEventListener('click', function () { switchPanel(1); }, false);
  window.StudyDeck.bindSwipe(element('swipe-area'), testSwipe);
  element('start-timer').addEventListener('click', testTimer, false);
  element('play-tone').addEventListener('click', playAudio, false);
  element('heard-tone').addEventListener('click', function () {
    element('heard-tone').disabled = true;
    show('audio-result', 'Audio', 'pass', 'Passed: tone heard');
  }, false);
  audio.addEventListener('ended', function () { finishAudio(); }, false);
  audio.addEventListener('error', function () {
    finishAudio(audio.error ? 'media error ' + audio.error.code : 'media error');
  }, false);
  window.addEventListener('resize', updateReport, false);
  window.addEventListener('orientationchange', updateReport, false);
  runChecks();
  records('load');
}());
