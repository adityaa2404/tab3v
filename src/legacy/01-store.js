(function () {
  'use strict';
  var local = window.StudyDeckLocal = {};
  var stores = ['meta', 'entities', 'timer_state', 'outbox'];
  var fallbackKey = 'studydeck:workspace:v1';
  var storeKey = 'workspace';

  local.copy = function (value) {
    return JSON.parse(JSON.stringify(value));
  };

  local.fresh = function () {
    var values = new Uint32Array(2);
    var prefix;
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(values);
      prefix = values[0].toString(36) + values[1].toString(36);
    } else {
      prefix = Date.now().toString(36) + Math.random().toString(36).slice(2);
    }
    return {
      meta: { seq: 0, prefix: 'local-' + prefix, seeded: false },
      entities: {
        subjects: {}, topics: {}, goals: {}, tasks: {}, sessions: {},
        presets: {}, drafts: {}, resources: {}, preferences: {}
      },
      timer_state: {},
      outbox: []
    };
  };

  function message(error) {
    return error && error.name === 'QuotaExceededError'
      ? 'Browser storage is full. Export your records before clearing anything.'
      : 'The browser could not save the local workspace.';
  }

  local.open = function (ready) {
    var database;
    var request;
    var finished = false;
    var timeout;

    function finish(store) {
      if (!finished) {
        finished = true;
        window.clearTimeout(timeout);
        ready(store);
      }
    }

    function fallback() {
      var storage;
      try {
        storage = window.localStorage;
        storage.setItem(fallbackKey + ':probe', '1');
        if (storage.getItem(fallbackKey + ':probe') !== '1') {
          throw new Error('unavailable');
        }
        storage.removeItem(fallbackKey + ':probe');
      } catch (error) {
        finish({ mode: 'Storage unavailable', transaction: function (change, done) {
          done('Local storage is unavailable. Changes cannot be saved.');
        } });
        return;
      }
      finish({ mode: 'localStorage fallback', transaction: function (change, done) {
        var previous;
        var state;
        var result;
        var encoded;
        try {
          previous = storage.getItem(fallbackKey);
          state = previous ? JSON.parse(previous) : local.fresh();
          result = change(state);
          if (result !== false) {
            encoded = JSON.stringify(state);
            if (encoded.length * 2 > 1048576) {
              done('The localStorage fallback is full. Export your workspace to keep a copy.');
              return;
            }
            if (storage.getItem(fallbackKey) !== previous) {
              done('Another tab changed the workspace. Close the other tab and try again.');
              return;
            }
            storage.setItem(fallbackKey, encoded);
          }
        } catch (error) {
          done(error instanceof LocalError ? error.message : message(error));
          return;
        }
        done(null, state, result);
      } });
    }

    function indexed(db) {
      return { mode: 'IndexedDB', transaction: function (change, done) {
        var transaction;
        var state = {};
        var pending = stores.length;
        var failure;
        var result;
        try {
          transaction = db.transaction(stores, 'readwrite');
        } catch (error) {
          done(message(error));
          return;
        }
        transaction.oncomplete = function () { done(null, state, result); };
        transaction.onabort = function () { done(failure || message(transaction.error)); };
        stores.forEach(function (name) {
          var read = transaction.objectStore(name).get(storeKey);
          read.onsuccess = function () {
            state[name] = read.result;
            pending -= 1;
            if (pending !== 0) {
              return;
            }
            try {
              if (!state.meta) {
                state = local.fresh();
              }
              result = change(state);
              if (result !== false) {
                stores.forEach(function (key) {
                  transaction.objectStore(key).put(state[key], storeKey);
                });
              }
            } catch (error) {
              failure = error instanceof LocalError ? error.message : message(error);
              transaction.abort();
            }
          };
        });
      } };
    }

    try {
      database = window.indexedDB || window.webkitIndexedDB;
      if (!database) {
        fallback();
        return;
      }
      request = database.open('studydeck-local', 1);
    } catch (error) {
      fallback();
      return;
    }
    timeout = window.setTimeout(function () {
      finish({ mode: 'Storage unavailable', transaction: function (change, done) {
        done('IndexedDB did not open. Close other StudyDeck tabs and reload.');
      } });
    }, 5000);
    request.onupgradeneeded = function () {
      stores.forEach(function (name) { request.result.createObjectStore(name); });
    };
    request.onerror = function () {
      // Once a database exists, preserve its contents rather than silently starting a second workspace.
      if (!finished && request.error && request.error.name === 'SecurityError') {
        fallback();
      } else {
        finish({ mode: 'Storage unavailable', transaction: function (change, done) {
          done('IndexedDB could not be opened. Local data was not modified.');
        } });
      }
    };
    request.onsuccess = function () {
      var db = request.result;
      if (finished) {
        db.close();
        return;
      }
      db.onversionchange = function () { db.close(); };
      finish(indexed(db));
    };
  };

  function LocalError(text) { this.message = text; }
  local.invalid = function (text) { throw new LocalError(text); };
}());
