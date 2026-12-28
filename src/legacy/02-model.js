(function (local) {
  'use strict';
  var day = 86400000;
  var offset = 19800000;
  var safe = 8640000000000000;
  var own = Object.prototype.hasOwnProperty;
  var catalog = [
    ['oops', 'OOPs', '#FB7185', 'Abstraction|Encapsulation|Inheritance|Polymorphism|SOLID'],
    ['dbms', 'DBMS', '#F59E0B', 'SQL|Keys|Normalization|Indexing|Transactions|ACID'],
    ['os', 'OS', '#7DD3FC', 'Processes|Threads|Scheduling|Memory|Deadlock|File systems'],
    ['cns', 'CNS', '#67E8F9', 'TCP/IP|OSI|DNS|HTTP|Routing|TLS'],
    ['lld', 'LLD', '#C4B5FD', 'Design patterns|UML|Interfaces|Class design|SOLID'],
    ['hld', 'HLD', '#A5B4FC', 'Caching|Queues|Sharding|Load balancing|Distributed systems'],
    ['agentic-ai', 'Agentic AI', '#86EFAC', 'Agent orchestration|MCP|RAG|Tool calling|Evaluations|Guardrails'],
    ['golang', 'Go Lang', '#6EE7B7', 'Types|Interfaces|Goroutines|Channels|Context|Tests'],
    ['dsa', 'DSA', '#F0ABFC', 'Arrays|Strings|Trees|Graphs|DP|Searching|Sorting']
  ];

  function values(map) {
    return Object.keys(map).map(function (key) { return map[key]; });
  }

  function nextId(state) {
    state.meta.seq += 1;
    return state.meta.prefix + '-' + state.meta.seq.toString(36);
  }

  function record(state, table, id) {
    return id && own.call(state.entities[table], id) ? state.entities[table][id] : null;
  }

  function persist(state, table, input, id) {
    var previous = record(state, table, id);
    var item = local.copy(input);
    item.id = id || nextId(state);
    item.revision = previous ? previous.revision + 1 : 1;
    item.createdAt = previous ? previous.createdAt : Date.now();
    item.updatedAt = Date.now();
    state.entities[table][item.id] = item;
    state.outbox.push({ id: nextId(state), entity: table, entityId: item.id, revision: item.revision,
      operation: item.archived ? 'archive' : previous ? 'update' : 'create', value: item });
    return item;
  }

  local.seed = function (state) {
    if (state.meta.seeded) {
      return false;
    }
    catalog.forEach(function (entry, index) {
      var id = 'seed-' + entry[0];
      state.entities.subjects[id] = { id: id, name: entry[1], color: entry[2], description: '', order: index, revision: 0 };
      entry[3].split('|').forEach(function (name, position) {
        var topicId = id + '-' + (position + 1);
        state.entities.topics[topicId] = { id: topicId, subjectId: id, name: name, status: 'not_started', notes: '', revision: 0 };
      });
    });
    state.meta.seeded = true;
  };

  local.rows = function (state, table, archived) {
    return values(state.entities[table]).filter(function (item) { return !!item.archived === !!archived; });
  };
  local.record = record;
  local.preferences = function (state) { return record(state, 'preferences', 'local-settings') || {}; };

  function string(value, max, label, required) {
    var result = typeof value === 'string' ? value.trim() : '';
    if (result.length > max || (required && !result)) {
      local.invalid(label + (required ? ' is required and must have at most ' : ' must have at most ') + max + ' characters.');
    }
    return result;
  }

  function integer(value, min, max, label) {
    var number = Number(value);
    if (!isFinite(number) || Math.floor(number) !== number || number < min || number > max || value === '') {
      local.invalid(label + ' must be a whole number in the supported range.');
    }
    return number;
  }

  function choice(value, choices, label) {
    if (choices.indexOf(value) === -1) {
      local.invalid('Choose a valid ' + label + '.');
    }
    return value;
  }

  function pad(number) { return number < 10 ? '0' + number : String(number); }
  function dateAt(ms) {
    var date = new Date(ms + offset);
    return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
  }
  function timeAt(ms) {
    var date = new Date(ms + offset);
    return pad(date.getUTCHours()) + ':' + pad(date.getUTCMinutes());
  }
  function calendarTime(value, time) {
    var bits = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    var clock = /^(\d{2}):(\d{2})$/.exec(time || '00:00');
    var stamp;
    if (!bits || !clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) {
      local.invalid('Enter a date and time in the displayed format.');
    }
    stamp = Date.UTC(Number(bits[1]), Number(bits[2]) - 1, Number(bits[3]), Number(clock[1]), Number(clock[2])) - offset;
    if (dateAt(stamp) !== value || stamp < 0) {
      local.invalid('Enter a valid date.');
    }
    return stamp;
  }
  local.dateAt = dateAt;
  local.timeAt = timeAt;
  local.calendarTime = calendarTime;
  local.day = day;
  local.duration = function (time, seconds) {
    var whole = Math.max(0, Math.floor(time / 1000));
    var hours = Math.floor(whole / 3600);
    var minutes = Math.floor(whole / 60) % 60;
    return seconds ? pad(hours) + ':' + pad(minutes) + ':' + pad(whole % 60) : pad(hours) + 'h ' + pad(minutes) + 'm';
  };
  local.studyTime = function (time) {
    return time > 0 && time < 1000 ? '<1s' : local.duration(time, time % 60000 >= 1000);
  };

  function assigned(state, data, requireSubject) {
    var subject = record(state, 'subjects', data.subjectId);
    var topic = record(state, 'topics', data.topicId);
    var task = record(state, 'tasks', data.taskId);
    if ((data.subjectId && !subject) || (requireSubject && (!subject || subject.archived))) {
      local.invalid('Choose an active subject.');
    }
    if (data.topicId && (!topic || !subject || topic.subjectId !== subject.id)) {
      local.invalid('Choose a topic in the selected subject.');
    }
    if (data.taskId && (!task || (task.subjectId && task.subjectId !== data.subjectId))) {
      local.invalid('Choose a task in the selected subject.');
    }
    return { subjectId: subject ? subject.id : '', topicId: topic ? topic.id : '', taskId: task ? task.id : '' };
  }
  function extend(target, valuesToAdd) {
    Object.keys(valuesToAdd).forEach(function (key) { target[key] = valuesToAdd[key]; });
    return target;
  }

  function unique(state, table, key, value, id, subjectId) {
    var normalized = value.toLowerCase();
    if (local.rows(state, table, false).some(function (item) {
      return item.id !== id && item[key].toLowerCase() === normalized && (!subjectId || item.subjectId === subjectId);
    })) {
      local.invalid('That name already exists.');
    }
  }

  function preset(data) {
    return {
      focus: integer(data.focus, 1, 180, 'Focus'),
      short: integer(data.short, 1, 60, 'Short break'),
      long: integer(data.long, 1, 120, 'Long break'),
      target: integer(data.target, 1, 12, 'Sessions per cycle')
    };
  }

  var validators = {
    subjects: function (state, data, id) {
      var name = string(data.name, 100, 'Subject name', true);
      unique(state, 'subjects', 'name', name, id);
      if (!/^#[a-fA-F0-9]{6}$/.test(data.color)) { local.invalid('Choose a valid subject color.'); }
      return {
        name: name, color: data.color, description: string(data.description, 2000, 'Description'),
        order: typeof data.order === 'number' ? data.order : local.rows(state, 'subjects', false).length
      };
    },
    topics: function (state, data, id) {
      var link = assigned(state, data, true);
      var name = string(data.name, 150, 'Topic name', true);
      var previous = record(state, 'topics', id);
      if (previous && previous.subjectId !== link.subjectId) { local.invalid('Create a new topic to use a different subject.'); }
      unique(state, 'topics', 'name', name, id, link.subjectId);
      return { name: name, subjectId: link.subjectId, notes: string(data.notes, 2000, 'Notes'),
        status: choice(data.status, ['not_started', 'in_progress', 'completed', 'revised'], 'learning status') };
    },
    goals: function (state, data, id) {
      var link = assigned(state, data);
      var period = choice(data.period, ['daily', 'weekly'], 'goal period');
      if (local.rows(state, 'goals', false).some(function (goal) {
        return goal.id !== id && goal.subjectId === link.subjectId && goal.period === period;
      })) { local.invalid('A goal for that subject and period already exists. Edit that goal first.'); }
      return { subjectId: link.subjectId, period: period, minutes: integer(data.minutes, 1, 10080, 'Target minutes') };
    },
    tasks: function (state, data, id) {
      var current = record(state, 'tasks', id) || {};
      var parent = record(state, 'tasks', data.parentId);
      var rule = choice(data.repeat || 'none', ['none', 'daily', 'weekly', 'monthly'], 'recurrence');
      if (data.parentId && (!parent || parent.archived || parent.id === id || parent.parentId)) {
        local.invalid('A subtask must belong to an active top-level task.');
      }
      if (data.due) { calendarTime(data.due, data.time); }
      if (data.time && !data.due) { local.invalid('Set a date for the due time.'); }
      if (rule !== 'none' && (!data.due || parent)) { local.invalid('A recurring task needs a due date and cannot be a subtask.'); }
      return extend(assigned(state, data), {
        name: string(data.name, 200, 'Task title', true),
        notes: string(data.notes, 2000, 'Notes'),
        priority: integer(data.priority || 4, 1, 4, 'Priority'),
        due: data.due || '', time: data.time || '', parentId: parent ? parent.id : '', repeat: rule,
        anchor: current.repeat === rule && current.repeat !== 'none' && current.due === data.due
          ? current.anchor : data.due ? Number(data.due.slice(8)) : 0,
        series: current.series || '', completed: current.completed || 0,
        nextId: current.nextId || '', template: current.template || ''
      });
    },
    presets: function (state, data, id) {
      var name = string(data.name, 80, 'Preset name', true);
      unique(state, 'presets', 'name', name, id);
      return extend(preset(data), { name: name });
    },
    drafts: function (state, data) {
      var dayEvent = !!data.allDay;
      var start = calendarTime(data.startDate, dayEvent ? '' : data.startTime);
      var end = calendarTime(data.endDate || data.startDate, dayEvent ? '' : data.endTime) + (dayEvent ? day : 0);
      if (end <= start) { local.invalid('The event must end after it starts.'); }
      return extend(assigned(state, data), {
        name: string(data.name, 200, 'Event title', true), notes: string(data.notes, 2000, 'Notes'),
        location: string(data.location, 300, 'Location'), start: start, end: end, allDay: dayEvent,
        repeat: choice(data.repeat || 'none', ['none', 'daily', 'weekly'], 'recurrence')
      });
    },
    resources: function (state, data) {
      var kind = choice(data.kind || 'url', ['url', 'note'], 'resource type');
      var url = kind === 'url' ? string(data.url, 2048, 'URL', true) : '';
      if (url && !/^https?:\/\/[^\s/]+(?:[/?#]|$)/i.test(url)) {
        local.invalid('Enter a complete HTTP or HTTPS link.');
      }
      return extend(assigned(state, data), { name: string(data.name, 200, 'Resource title', true), kind: kind,
        url: url, notes: string(data.notes, 2000, 'Notes') });
    },
    preferences: function (state, data) {
      var location = string(data.location, 100, 'Location');
      var latitude = data.latitude === '' || data.latitude == null ? null : Number(data.latitude);
      var longitude = data.longitude === '' || data.longitude == null ? null : Number(data.longitude);
      if ((latitude !== null || longitude !== null) && (latitude === null || longitude === null ||
          !isFinite(latitude) || !isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)) {
        local.invalid('Enter both coordinates in their valid ranges.');
      }
      return { location: location, latitude: latitude, longitude: longitude, sound: !!data.sound,
        city: latitude === null && studyCities.indexOf(location) >= 0 ? location : '' };
    }
  };
  local.save = function (state, table, data, id) {
    return persist(state, table, validators[table](state, data, id), id);
  };

  function overlap(state, segments, id) {
    var activeConflict = ['pomodoro', 'free'].some(function (kind) {
      var timer = state.timer_state[kind];
      if (!timer || !timer.track || timer.status === 'ready') { return false; }
      return segments.some(function (span) {
        return (timer.status === 'running' && span[1] > timer.since) ||
          timer.segments.some(function (prior) { return span[0] < prior[1] && prior[0] < span[1]; });
      });
    });
    if (activeConflict) { return true; }
    return local.rows(state, 'sessions', false).some(function (entry) {
      if (!entry.tracked || entry.id === id) { return false; }
      return entry.segments.some(function (prior) {
        return segments.some(function (span) { return span[0] < prior[1] && prior[0] < span[1]; });
      });
    });
  }
  local.archive = function (state, table, id, archived) {
    var item = record(state, table, id);
    if (!item) { local.invalid('Record not found.'); }
    if (!archived) {
      if (table === 'sessions' && item.tracked && overlap(state, item.segments, item.id)) {
        local.invalid('Restoring this session would overlap another study session.');
      }
      if (table === 'subjects' || table === 'topics' || table === 'presets' || table === 'goals') {
        validators[table](state, item, id);
      }
      if (table === 'tasks' && item.parentId && record(state, 'tasks', item.parentId).archived) {
        local.invalid('Restore the parent task first.');
      }
    }
    if (table === 'tasks' && !item.parentId) {
      local.rows(state, 'tasks', !archived).forEach(function (child) {
        if (child.parentId === id && (archived || child.archivedWithParent)) {
          persist(state, table, extend(local.copy(child), { archived: archived, archivedWithParent: archived }), child.id);
        }
      });
    }
    return persist(state, table, extend(local.copy(item), { archived: archived }), item.id);
  };

  function elapsed(timer, now) {
    return timer.carry + (timer.status === 'running' ? Math.max(0, now - timer.since) : 0);
  }
  local.elapsed = elapsed;
  function closeSpan(timer, at) {
    if (timer.status === 'running' && at > timer.since) {
      timer.segments.push([timer.since, at]);
      timer.carry += at - timer.since;
    }
  }
  function canTrack(state, kind, track) {
    var other = state.timer_state[kind === 'pomodoro' ? 'free' : 'pomodoro'];
    if (track && other && other.track && other.status === 'running') {
      local.invalid('Pause or stop the other tracked timer before starting this one.');
    }
  }
  local.startTimer = function (state, kind, data, now) {
    var previous = state.timer_state[kind];
    var configured = kind === 'pomodoro' ? preset(data) : null;
    var phase = configured ? choice(data.phase, ['focus', 'short', 'long'], 'phase') : 'free';
    var mode = configured ? 'countdown' : choice(data.mode, ['stopwatch', 'countdown'], 'timer mode');
    var track = configured ? phase === 'focus' : !!data.track;
    var planned = 0;
    if (previous && previous.status !== 'ready') { local.invalid('Stop or reset the timer before starting a new one.'); }
    canTrack(state, kind, track);
    if (configured) {
      planned = configured[phase] * 60000;
    } else if (mode === 'countdown') {
      planned = (integer(data.hours, 0, Math.floor(safe / 3600000), 'Hours') * 3600 +
        integer(data.minutes, 0, 59, 'Minutes') * 60 + integer(data.seconds, 0, 59, 'Seconds')) * 1000;
      if (planned <= 0 || now + planned > safe) { local.invalid('Enter a positive countdown that fits the clock range.'); }
    }
    state.timer_state[kind] = extend(assigned(state, data, track), {
      kind: kind, phase: phase, mode: mode, status: 'running', start: now, since: now, carry: 0,
      track: track, planned: planned, segments: [], laps: [], cycle: previous ? previous.cycle : 0,
      config: configured, sound: data.sound, music: !configured && mode === 'countdown' && data.music !== 'chime'
    });
  };

  function saveSession(state, data, id) {
    var end = 0;
    var segments = data.segments;
    if (!segments.length) { local.invalid('A session needs recorded time.'); }
    segments.forEach(function (span) {
      if (span[0] < end || span[0] < 0 || span[1] <= span[0] || span[1] > safe) {
        local.invalid('Session intervals must be positive and ordered.');
      }
      end = span[1];
    });
    if (data.tracked && overlap(state, segments, id)) { local.invalid('This session overlaps recorded study time.'); }
    return persist(state, 'sessions', data, id);
  }

  function endTimer(state, kind, at, natural, discard) {
    var timer = state.timer_state[kind];
    var cycle = timer.cycle;
    var phase = 'focus';
    closeSpan(timer, at);
    timer.status = 'ready';
    if (!discard && timer.segments.length && (kind === 'free' || timer.phase === 'focus')) {
      saveSession(state, {
        kind: kind, tracked: timer.track, subjectId: timer.subjectId, topicId: timer.topicId, taskId: timer.taskId,
        name: '', notes: '', segments: timer.segments, completed: kind === 'pomodoro' && natural,
        provenance: 'timer', laps: timer.laps
      });
    }
    if (!discard && kind === 'pomodoro' && timer.phase === 'focus' && natural) {
      cycle += 1;
      phase = cycle >= timer.config.target ? 'long' : 'short';
      if (phase === 'long') { cycle = 0; }
    }
    state.timer_state[kind] = extend(timer, {
      status: 'ready', phase: phase, since: 0, carry: 0, segments: [], laps: [], cycle: cycle, finished: natural ? at : 0
    });
  }

  local.reconcile = function (state, now) {
    var changed = false;
    ['pomodoro', 'free'].forEach(function (kind) {
      var timer = state.timer_state[kind];
      if (timer && timer.status === 'running' && timer.planned && elapsed(timer, now) >= timer.planned) {
        endTimer(state, kind, timer.since + timer.planned - timer.carry, true, false);
        changed = true;
      }
    });
    return changed;
  };
  local.timerAction = function (state, kind, action, now, confirmed) {
    var timer = state.timer_state[kind];
    if (!timer) { return false; }
    if (action === 'skip') {
      if (kind !== 'pomodoro' || (timer.phase !== 'short' && timer.phase !== 'long')) { return false; }
      endTimer(state, kind, now, false, true);
      return true;
    }
    if (timer.status === 'ready') { return false; }
    if (action === 'pause' && timer.status === 'running') {
      closeSpan(timer, now);
      timer.status = 'paused';
    } else if (action === 'resume' && timer.status === 'paused') {
      canTrack(state, kind, timer.track);
      timer.status = 'running';
      timer.since = Math.max(now, timer.segments.length ? timer.segments[timer.segments.length - 1][1] : timer.start);
    } else if (action === 'stop' || action === 'reset') {
      endTimer(state, kind, now, false, action !== 'stop');
    } else if (action === 'lap' && kind === 'free') {
      if (timer.laps.length >= 200) { local.invalid('Save the session before recording more laps.'); }
      timer.laps.push({ id: nextId(state), elapsed: elapsed(timer, now), name: '' });
    } else if (action === 'remove-lap' && confirmed) {
      timer.laps = timer.laps.filter(function (lap) { return lap.id !== confirmed; });
    } else {
      return false;
    }
    return true;
  };

  local.updateLap = function (state, id, lapId, data) {
    var entry = local.copy(record(state, 'sessions', id));
    var index;
    if (!entry || entry.archived) { local.invalid('Choose an active session.'); }
    for (index = 0; index < entry.laps.length; index += 1) {
      if (entry.laps[index].id === lapId) {
        if (data.remove) { entry.laps.splice(index, 1); }
        else { entry.laps[index].name = string(data.name, 80, 'Lap label'); }
        return persist(state, 'sessions', entry, id);
      }
    }
    local.invalid('This lap is no longer available.');
  };

  local.manualSession = function (state, data, id, now) {
    var existing = record(state, 'sessions', id);
    var kind = choice(data.kind, ['pomodoro', 'free'], 'timer type');
    var track = kind === 'pomodoro' || !!data.track;
    var retain = existing && data.keepIntervals;
    var keepCategory = retain && kind === existing.kind && track === existing.tracked;
    var spans = retain ? existing.segments : [[calendarTime(data.date, data.start), calendarTime(data.endDate || data.date, data.end)]];
    if (!retain && spans[0][1] > now) { local.invalid('Recorded study cannot end in the future.'); }
    var requireSubject = track && (!keepCategory || !data.subjectId || data.subjectId !== existing.subjectId);
    return saveSession(state, extend(assigned(state, data, requireSubject), {
      kind: kind, tracked: track, name: string(data.name, 200, 'Session title'),
      notes: string(data.notes, 2000, 'Notes'), segments: spans,
      completed: !!(keepCategory && existing.completed), provenance: existing ? (keepCategory ? existing.provenance : 'edited') : 'manual',
      laps: existing ? existing.laps : []
    }), id);
  };

  function advanceDate(task, today) {
    var base = calendarTime(task.due, '');
    var minimum = Math.max(base, calendarTime(today, ''));
    var step = (task.repeat === 'weekly' ? 7 : 1) * day;
    var date;
    var current;
    var year;
    var month;
    var next;
    if (task.repeat !== 'monthly') { return dateAt(base + (Math.floor((minimum - base) / step) + 1) * step); }
    date = new Date(base + offset);
    current = new Date(minimum + offset);
    year = current.getUTCFullYear();
    month = current.getUTCMonth();
    if (year === date.getUTCFullYear() && month === date.getUTCMonth()) { month += 1; }
    next = Date.UTC(year, month, Math.min(task.anchor, new Date(Date.UTC(year, month + 1, 0)).getUTCDate())) - offset;
    if (next <= minimum) {
      month += 1;
      next = Date.UTC(year, month, Math.min(task.anchor, new Date(Date.UTC(year, month + 1, 0)).getUTCDate())) - offset;
    }
    return dateAt(next);
  }

  local.completeTask = function (state, id, now) {
    var current = record(state, 'tasks', id);
    var task = local.copy(current);
    var next;
    var generatedId;
    var prior;
    if (current.completed) {
      next = record(state, 'tasks', task.nextId);
      if (next && !next.archived) {
        if (next.completed || next.revision !== task.nextRevision) {
          local.invalid('The next occurrence was changed. Its existing record has been preserved.');
        }
        local.archive(state, 'tasks', next.id, true);
      }
      task.completed = 0;
      task.nextId = '';
    } else {
      if (local.rows(state, 'tasks', false).some(function (child) { return child.parentId === id && !child.completed; })) {
        local.invalid('Complete the subtasks first.');
      }
      task.completed = now;
      if (task.repeat !== 'none') {
        task.series = task.series || id;
        next = extend(local.copy(task), { completed: 0, due: advanceDate(task, dateAt(now)), nextId: '', archived: false });
        generatedId = next.series + '-' + next.due;
        prior = record(state, 'tasks', generatedId);
        if (!prior || prior.archived) {
          next = persist(state, 'tasks', next, generatedId);
          task.nextId = next.id;
          task.nextRevision = next.revision;
        }
      }
    }
    return persist(state, 'tasks', task, id);
  };

  local.rangeTime = function (segments, low, high) {
    return segments.reduce(function (sum, span) {
      return sum + Math.max(0, Math.min(span[1], high) - Math.max(span[0], low));
    }, 0);
  };
  local.summary = function (state, low, high, kind) {
    var result = { total: 0, pomodoro: 0, free: 0, completed: 0, subjects: {}, topics: {}, sessions: [] };
    local.rows(state, 'sessions', false).forEach(function (entry) {
      if (!entry.tracked || (kind && kind !== entry.kind)) { return; }
      var end = entry.segments[entry.segments.length - 1][1];
      if (entry.completed && end >= low && end < high) { result.completed += 1; }
      var total = local.rangeTime(entry.segments, low, high);
      if (!total) { return; }
      result.total += total;
      result[entry.kind] += total;
      result.subjects[entry.subjectId] = (result.subjects[entry.subjectId] || 0) + total;
      if (entry.topicId) { result.topics[entry.topicId] = (result.topics[entry.topicId] || 0) + total; }
      result.sessions.push(entry);
    });
    return result;
  };

  local.exportState = function (state) {
    var records = extend({}, state.entities);
    delete records.preferences;
    return JSON.stringify({ format: 'studydeck-local', version: 1, records: records }, null, 2);
  };
  local.readBackup = function (text) {
    var backup;
    try { backup = JSON.parse(text); } catch (error) { local.invalid('Enter a valid StudyDeck JSON backup.'); }
    if (!backup || backup.format !== 'studydeck-local' || backup.version !== 1 || !backup.records) {
      local.invalid('This is not a supported StudyDeck backup.');
    }
    return backup.records;
  };
  local.mergeBackup = function (state, incoming, preview, now) {
    var tables = ['subjects', 'topics', 'goals', 'presets', 'tasks', 'drafts', 'resources', 'sessions'];
    var count = { added: 0, kept: 0 };
    var archived = [];
    tables.forEach(function (table) {
      Object.keys(incoming[table] || {}).forEach(function (id) {
        var item = incoming[table][id];
        var prepared;
        if (!/^[a-z0-9][a-z0-9_-]{0,127}$/.test(id) || !item || typeof item !== 'object') { local.invalid('A backup record is invalid.'); }
        if (record(state, table, id)) { count.kept += 1; return; }
        count.added += 1;
        if (preview) { return; }
        if (table === 'sessions') {
          if (!Array.isArray(item.segments) || !item.segments.length || !item.segments.every(function (span) {
            return Array.isArray(span) && span.length === 2 && typeof span[0] === 'number' && typeof span[1] === 'number';
          }) || item.segments[item.segments.length - 1][1] > now + 60000) { local.invalid('A backup session has invalid intervals.'); }
          if (item.tracked && !item.subjectId) { local.invalid('A study session needs a subject.'); }
          saveSession(state, extend(assigned(state, item), {
            kind: choice(item.kind, ['free', 'pomodoro'], 'timer type'), tracked: !!item.tracked,
            name: string(item.name, 200, 'Session title'), notes: string(item.notes, 2000, 'Notes'),
            segments: item.segments, completed: item.kind === 'pomodoro' && item.tracked && !!item.completed,
            provenance: choice(item.provenance, ['timer', 'manual', 'edited'], 'session source'),
            laps: (Array.isArray(item.laps) ? item.laps : []).slice(0, 200).map(function (lap) {
              return { id: nextId(state), name: string(lap.name, 80, 'Lap label'), elapsed: integer(lap.elapsed, 0, safe, 'Lap time') };
            })
          }), id);
        } else {
          if (table === 'drafts') {
            prepared = extend(local.copy(item), { startDate: dateAt(item.start), startTime: timeAt(item.start),
              endDate: dateAt(item.end - (item.allDay ? day : 0)), endTime: timeAt(item.end) });
          } else {
            prepared = item;
          }
          prepared = validators[table](state, prepared, id);
          if (table === 'tasks') {
            prepared.completed = item.completed ? integer(item.completed, 1, now, 'Completion time') : 0;
            if (prepared.repeat !== 'none') { prepared.anchor = integer(item.anchor, 1, 31, 'Recurrence date'); }
          }
          persist(state, table, prepared, id);
        }
        if (item.archived) { archived.push({ table: table, id: id }); }
      });
    });
    archived.forEach(function (item) {
      persist(state, item.table, extend(local.copy(record(state, item.table, item.id)), { archived: true }), item.id);
    });
    return count;
  };
}(window.StudyDeckLocal));
