(function (root, factory) {
  const data = root.NightWatchData || (typeof require === 'function' ? require('./data.js').NightWatchData : null);
  const api = factory(data);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NightWatchSolver = api.NightWatchSolver;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (NightWatchData) {
  'use strict';

  if (!NightWatchData) throw new Error('缺少默认数据');

  const clone = value => JSON.parse(JSON.stringify(value));
  const sum = values => values.reduce((total, value) => total + value, 0);
  const pairCost = values => {
    const n = values.length;
    return n < 2 ? 0 : n * sum(values.map(value => value * value)) - Math.pow(sum(values), 2);
  };
  const incrementCost = (values, index) => {
    const n = values.length;
    if (n < 2) return 0;
    const total = sum(values);
    return n * (2 * values[index] + 1) - 2 * total - 1;
  };
  const codeMap = cfg => Object.fromEntries(cfg.codes.map(code => [code.id, code]));
  const personMap = cfg => Object.fromEntries(cfg.people.map(person => [person.id, person]));
  const isTeacher = person => person && person.qualification === '教员';
  const isFixed = (cfg, person) => cfg.rules.enforceFixedCodes && Boolean(person.fixedCode);
  const isYeQingX3 = (cfg, person, previousCode, currentCode) =>
    cfg.rules.allowYeQingConsecutiveX3 && person.name === '叶青' &&
    ((previousCode === 'X3' && currentCode === 'X3') || (previousCode === currentCode && ['J1', 'J6', 'J7'].includes(currentCode)));
  const familyCode = code => code && code.family !== 'J';
  const sideCodes = (cfg, side) => cfg.codes.filter(code => code.family === side).map(code => code.id);
  const sidePeople = (cfg, side) => cfg.people.filter(person => person.codes.some(code => codeMap(cfg)[code] && codeMap(cfg)[code].family === side));
  const teacherGroup = (cfg, side) => sidePeople(cfg, side).filter(isTeacher);
  const personCodeOnNight = (night, personId) => Object.keys(night.assignments).find(code => night.assignments[code] === personId);

  function makeRng(seed) {
    let state = (Number(seed) || 1) >>> 0;
    return function () {
      state += 0x6D2B79F5;
      let value = state;
      value = Math.imul(value ^ value >>> 15, value | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
  }

  function shuffled(values, rng) {
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function parseDate(value) {
    const parts = String(value).split('-').map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  }

  function formatDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function addDays(value, days) {
    const date = parseDate(value);
    date.setUTCDate(date.getUTCDate() + days);
    return formatDate(date);
  }

  function canonicalPartners(cfg) {
    const seen = new Set();
    const result = [];
    for (const partner of cfg.partners) {
      const key = [partner.a, partner.b].sort().join('+');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(partner);
    }
    return result;
  }

  function preflight(cfg) {
    const errors = [];
    if (!cfg || !Array.isArray(cfg.codes) || !Array.isArray(cfg.people)) return ['配置缺少代码或人员列表'];
    const codes = codeMap(cfg);
    if (cfg.codes.length !== 13 || cfg.people.length !== 13) errors.push(`需要 13 个代码与 13 名人员，当前为 ${cfg.codes.length} 个代码、${cfg.people.length} 名人员`);
    if (new Set(cfg.codes.map(code => code.id)).size !== cfg.codes.length) errors.push('代码标识不能重复');
    if (new Set(cfg.people.map(person => person.id)).size !== cfg.people.length) errors.push('人员标识不能重复');
    if (new Set(cfg.people.map(person => person.name)).size !== cfg.people.length) errors.push('人员姓名不能重复');
    for (const person of cfg.people) {
      if (!person.codes.length) errors.push(`${person.name} 没有可值代码`);
      for (const code of person.codes) if (!codes[code]) errors.push(`${person.name} 的可值代码 ${code} 不存在`);
      if (person.fixedCode && !person.codes.includes(person.fixedCode)) errors.push(`${person.name} 的固定代码 ${person.fixedCode} 不在可值范围内`);
      if (cfg.rules.strictAlternation && !isFixed(cfg, person)) {
        const hasJ = person.codes.some(code => codes[code] && codes[code].family === 'J');
        const families = ['S', 'X'].filter(side => person.codes.some(code => codes[code] && codes[code].family === side));
        if (!hasJ) errors.push(`${person.name} 没有可交替的 J 码`);
        if (families.length !== 1) errors.push(`${person.name} 需要且只能属于 S 或 X 一个本族`);
      }
    }
    for (const code of cfg.codes) {
      if (!cfg.people.some(person => person.codes.includes(code.id))) errors.push(`${code.id} 没有任何可值人员`);
    }
    if (cfg.rules.requireTeacherForCritical) {
      for (const critical of ['S1', 'X1']) {
        if (codes[critical] && !cfg.people.some(person => isTeacher(person) && person.codes.includes(critical))) errors.push(`${critical} 没有可值教员`);
      }
    }
    for (const partner of cfg.partners) {
      if (!codes[partner.a] || !codes[partner.b]) errors.push(`搭档组 ${partner.a}+${partner.b} 包含不存在的代码`);
      if (partner.a === partner.b) errors.push(`搭档组 ${partner.a}+${partner.b} 不能使用同一代码`);
    }
    if (cfg.rules.strictAlternation) {
      for (const side of ['S', 'X']) {
        const people = sidePeople(cfg, side);
        const always = people.filter(person => isFixed(cfg, person) && codes[person.fixedCode] && codes[person.fixedCode].family === side).length;
        const never = people.filter(person => isFixed(cfg, person) && codes[person.fixedCode] && codes[person.fixedCode].family === 'J').length;
        const variable = people.length - always - never;
        const required = 3 - always;
        if (required < 0 || variable !== required * 2) errors.push(`${side} 侧在严格交替与固定代码下无法保持每夜 3 人：请调整固定代码或关闭严格交替`);
      }
    }
    return errors;
  }

  function emptyCounts(cfg, nights) {
    const counts = Object.fromEntries(cfg.people.map(person => [person.id, Object.fromEntries(cfg.codes.map(code => [code.id, 0]))]));
    for (const night of nights || []) {
      for (const code of cfg.codes) {
        const person = night.assignments[code.id];
        if (counts[person]) counts[person][code.id]++;
      }
    }
    return counts;
  }

  function analyze(cfg, nights) {
    const counts = emptyCounts(cfg, nights);
    const codes = {};
    for (const code of cfg.codes) {
      const eligible = cfg.people.filter(person => person.codes.includes(code.id)).map(person => person.id);
      const codeCounts = Object.fromEntries(eligible.map(id => [id, counts[id][code.id]]));
      const values = Object.values(codeCounts);
      codes[code.id] = { eligible, counts: codeCounts, range: values.length ? Math.max(...values) - Math.min(...values) : 0, pairCost: pairCost(values) };
    }
    const people = {};
    for (const person of cfg.people) {
      const values = person.codes.map(code => counts[person.id][code]);
      people[person.id] = { counts: clone(counts[person.id]), range: values.length ? Math.max(...values) - Math.min(...values) : 0, pairCost: pairCost(values) };
    }
    const critical = {};
    const big = {};
    for (const side of ['S', 'X']) {
      const criticalCode = side === 'S' ? 'S1' : 'X1';
      const teachers = teacherGroup(cfg, side).map(person => person.id);
      const nonTeachers = sidePeople(cfg, side).filter(person => !isTeacher(person)).map(person => person.id);
      critical[criticalCode] = {
        teachers,
        counts: Object.fromEntries(teachers.map(id => [id, counts[id][criticalCode]])),
        changesEveryNight: nights.every((night, index) => index === 0 || night.assignments[criticalCode] !== nights[index - 1].assignments[criticalCode])
      };
      const bigCodes = side === 'S' ? ['S1', 'S2'] : ['X1', 'X2'];
      const bigCount = id => sum(bigCodes.map(code => counts[id][code]));
      big[side] = {
        teachers: Object.fromEntries(teachers.map(id => [id, bigCount(id)])),
        nonTeachers: Object.fromEntries(nonTeachers.map(id => [id, bigCount(id)])),
        teacherValues: teachers.map(bigCount),
        teacherEqual: new Set(teachers.map(bigCount)).size <= 1
      };
    }
    return { nightCount: nights.length, counts, codes, people, critical, big };
  }

  function validate(cfg, nights) {
    const violations = [];
    const structural = [];
    const codes = codeMap(cfg);
    const people = personMap(cfg);
    const add = (rule, message, night, person, correctable = true) => violations.push({ rule, message, night: night == null ? null : night.index, person: person || null, correctable });
    const partners = canonicalPartners(cfg);

    for (let index = 0; index < nights.length; index++) {
      const night = { index, assignments: nights[index].assignments };
      const assignedPeople = Object.values(night.assignments);
      for (const code of cfg.codes) {
        const personId = night.assignments[code.id];
        if (!personId || !people[personId]) add('每晚代码不重不漏', `第 ${index + 1} 夜 ${code.id} 未安排有效人员`, night);
      }
      for (const code of Object.keys(night.assignments)) if (!codes[code]) add('每晚代码不重不漏', `第 ${index + 1} 夜含未知代码 ${code}`, night);
      if (assignedPeople.length !== cfg.codes.length) add('每晚代码不重不漏', `第 ${index + 1} 夜只有 ${assignedPeople.length} 个代码安排`, night);
      const duplicates = cfg.people.filter(person => assignedPeople.filter(id => id === person.id).length > 1);
      for (const person of duplicates) add('每晚代码不重不漏', `第 ${index + 1} 夜 ${person.name} 承担多个代码`, night, person.id);
      for (const code of cfg.codes) {
        const person = people[night.assignments[code.id]];
        if (!person) continue;
        if (cfg.rules.enforceQualifications && !person.codes.includes(code.id)) add('可值范围', `第 ${index + 1} 夜 ${person.name} 不可值 ${code.id}`, night, person.id);
        if (cfg.rules.requireTeacherForCritical && (code.id === 'S1' || code.id === 'X1') && !isTeacher(person)) add('S1/X1 教员资质', `第 ${index + 1} 夜 ${code.id} 由非教员 ${person.name} 承担`, night, person.id);
        if (isFixed(cfg, person) && person.fixedCode !== code.id) add('固定代码', `第 ${index + 1} 夜 ${person.name} 应固定为 ${person.fixedCode}，实际为 ${code.id}`, night, person.id);
      }
      for (const partner of partners) {
        const first = people[night.assignments[partner.a]];
        const second = people[night.assignments[partner.b]];
        if (!first || !second) continue;
        const pair = [first, second];
        const youngYoung = pair.every(person => person.qualification === '放单不足三年');
        const youngSemi = pair.some(person => person.qualification === '放单不足三年') && pair.some(person => person.qualification === '半放单');
        const semiSemi = pair.every(person => person.qualification === '半放单');
        if ((cfg.rules.forbidYoungYoung && youngYoung) || (cfg.rules.forbidYoungSemi && youngSemi) || (cfg.rules.forbidSemiSemi && semiSemi)) {
          add('搭档资质搭配', `第 ${index + 1} 夜 ${partner.a}+${partner.b} 为 ${first.name}（${first.shortQualification}）+${second.name}（${second.shortQualification}）`, night);
        }
        if (cfg.rules.enforceExactlyOneTeacher && partner.exactlyOneTeacher && pair.filter(isTeacher).length !== 1) {
          add('J2+J3 恰好一名教员', `第 ${index + 1} 夜 ${partner.a}+${partner.b} 的教员人数为 ${pair.filter(isTeacher).length}`, night);
        }
      }
    }

    for (const night of nights) {
      const marker = night.balancedS1Swap;
      if (!marker || !cfg.rules.balanceS1WithinPeriod) continue;
      if (night.assignments.S1 !== marker.to || night.assignments[marker.jCode] !== marker.from) {
        add('S1 均衡调班标记失效', `第 ${night.index + 1} 夜的 S1 调班已被修改，请重新生成`, night, marker.to);
      } else {
        structural.push({
          rule: 'S1 期内均衡调班',
          message: `第 ${night.period + 1} 期第 ${night.nightInPeriod} 夜，${people[marker.to].name} 接任 S1，${people[marker.from].name} 改值 ${marker.jCode}，用于将 4:2:2 调整为 3:3:2；仅两名调班教员的相邻相位/大夜连值作为明示例外`,
          person: marker.to,
          correctable: false
        });
      }
    }

    for (let index = 1; index < nights.length; index++) {
      for (const person of cfg.people) {
        const previousId = personCodeOnNight(nights[index - 1], person.id);
        const currentId = personCodeOnNight(nights[index], person.id);
        const previous = codes[previousId];
        const current = codes[currentId];
        if (!previous || !current) continue;
        const fixed = isFixed(cfg, person);
        const yeException = isYeQingX3(cfg, person, previousId, currentId);
        const previousFamily = previous.family === 'J' ? 'J' : previous.family;
        const currentFamily = current.family === 'J' ? 'J' : current.family;
        const rotationBoundary = cfg.rules.strictAlternation && cfg.rules.rotateCriticalTeacherPhases && !fixed &&
          nights[index - 1].period !== nights[index].period;
        const needsRotationException = cfg.rules.strictAlternation && previousFamily === currentFamily && !yeException;
        if (rotationBoundary && needsRotationException) {
          structural.push({
            rule: '集中岗位跨期轮换',
            message: `第 ${index}→${index + 1} 夜 ${person.name} 为 ${previousId}→${currentId}，用于更换下一期集中 S1/X1 的教员并重接相位；期内严格交替不受影响`,
            person: person.id,
            correctable: false
          });
        }
        const balancedS1Exception = cfg.rules.balanceS1WithinPeriod && [nights[index - 1], nights[index]].some(night => {
          const marker = night.balancedS1Swap;
          return marker && (marker.to === person.id || marker.from === person.id) && night.assignments.S1 === marker.to && night.assignments[marker.jCode] === marker.from;
        });
        if (balancedS1Exception) continue;
        if (cfg.rules.strictAlternation && !fixed && !rotationBoundary && previousFamily === currentFamily && !yeException) {
          add('本族与 J 严格交替', `第 ${index}→${index + 1} 夜 ${person.name} 连续为 ${currentFamily} 族（${previousId}→${currentId}）`, nights[index], person.id);
        }
        if (cfg.rules.noConsecutiveSameCode && !fixed && previous.group === current.group && !yeException && !(rotationBoundary && previous.family === 'J' && current.family === 'J')) {
          add('同一大类代码不连值', `第 ${index}→${index + 1} 夜 ${person.name} 连值同大类 ${previousId}→${currentId}`, nights[index], person.id);
        }
        if (cfg.rules.noConsecutiveBig && previous.big && current.big) {
          add('大夜不连续', `第 ${index}→${index + 1} 夜 ${person.name} 连值大夜 ${previousId}→${currentId}`, nights[index], person.id);
        }
        if (cfg.rules.noConsecutiveSmall && previous.small && current.small && !yeException) {
          add('小夜不连续', `第 ${index}→${index + 1} 夜 ${person.name} 连值小夜 ${previousId}→${currentId}`, nights[index], person.id);
        }
      }
    }

    const periods = new Map();
    for (const night of nights) {
      const period = night.period == null ? Math.floor(night.index / cfg.params.nightsPerPeriod) : night.period;
      if (!periods.has(period)) periods.set(period, []);
      periods.get(period).push(night);
    }
    if (cfg.rules.uniquePeriodJ) {
      for (const [period, rows] of periods) {
        for (const person of cfg.people) {
          if (isFixed(cfg, person)) continue;
          const assigned = rows.map(night => personCodeOnNight(night, person.id)).filter(code => codes[code] && codes[code].family === 'J');
          if (cfg.rules.limitComfortableCodes) {
            for (const code of ['J6', 'J7']) {
              const count = assigned.filter(codeId => codeId === code).length;
              if (count > 1) add('舒适代码期限次', `第 ${period + 1} 期 ${person.name} 的 ${code} 为 ${count} 次，最多允许 1 次`, rows[0], person.id);
            }
          }
          const duplicates = assigned.length - new Set(assigned).size;
          if (duplicates <= 0) continue;
          const eligibleJ = person.codes.filter(code => codes[code] && codes[code].family === 'J').length;
          const unavoidable = Math.max(0, assigned.length - eligibleJ);
          const structuralCount = Math.min(duplicates, unavoidable);
          if (structuralCount > 0) structural.push({
            rule: '结构性 J 码重复',
            message: `第 ${period + 1} 期 ${person.name} 有 ${assigned.length} 个 J 夜、仅 ${eligibleJ} 个可值 J 码，${structuralCount} 次重复由资质结构必然产生`,
            person: person.id,
            correctable: false
          });
          if (duplicates > unavoidable) add('期内 J 码不重样', `第 ${period + 1} 期 ${person.name} 有 ${duplicates - unavoidable} 次可避免的 J 码重复`, rows[0], person.id);
        }
      }
    }
    return { passes: violations.length === 0, violations, structural };
  }

  function combinations(values, count) {
    const result = [];
    function visit(start, selected) {
      if (selected.length === count) {
        result.push(selected.slice());
        return;
      }
      for (let index = start; index <= values.length - (count - selected.length); index++) {
        selected.push(values[index]);
        visit(index + 1, selected);
        selected.pop();
      }
    }
    visit(0, []);
    return result;
  }

  function enumeratePhases(cfg) {
    const codes = codeMap(cfg);
    const sidePhaseLists = {};
    for (const side of ['S', 'X']) {
      const people = sidePeople(cfg, side);
      const always = people.filter(person => isFixed(cfg, person) && codes[person.fixedCode] && codes[person.fixedCode].family === side);
      const never = people.filter(person => isFixed(cfg, person) && codes[person.fixedCode] && codes[person.fixedCode].family === 'J');
      const variable = people.filter(person => !always.includes(person) && !never.includes(person));
      const activeCount = 3 - always.length;
      const combos = combinations(variable, Math.max(0, activeCount));
      sidePhaseLists[side] = combos.map(combo => {
        const active = new Set([...always, ...combo].map(person => person.id));
        const bits = {};
        for (const person of people) {
          if (never.includes(person)) bits[person.id] = 1;
          else if (always.includes(person)) bits[person.id] = 0;
          else bits[person.id] = active.has(person.id) ? 0 : 1;
        }
        return bits;
      }).filter(bits => {
        for (const parity of [0, 1]) {
          const active = people.filter(person => (bits[person.id] === 0) === (parity === 0));
          if (cfg.rules.requireTeacherForCritical && !active.some(isTeacher)) return false;
        }
        return true;
      });
    }
    const phases = [];
    for (const sBits of sidePhaseLists.S) {
      for (const xBits of sidePhaseLists.X) phases.push({ bits: Object.assign({}, sBits, xBits), key: Object.keys(sBits).map(id => sBits[id]).join('') + '-' + Object.keys(xBits).map(id => xBits[id]).join('') });
    }
    return phases;
  }

  function inferNextPhase(cfg, history) {
    if (!history.length) return null;
    const last = history[history.length - 1];
    const bits = {};
    for (const person of cfg.people) {
      if (isFixed(cfg, person)) continue;
      const code = codeMap(cfg)[personCodeOnNight(last, person.id)];
      if (!code) continue;
      const lastFamily = code.family === 'J' ? 'J' : code.family;
      const nextFamily = cfg.rules.strictAlternation ? (lastFamily === 'J' ? code.family === 'J' && person.codes.some(id => codeMap(cfg)[id].family === 'S') ? 'S' : 'X' : 'J') : lastFamily;
      bits[person.id] = nextFamily === 'J' ? 1 : 0;
    }
    return bits;
  }

  function rankPhases(cfg, context) {
    const phases = context.phases || enumeratePhases(cfg);
    const counts = context.counts || emptyCounts(cfg, []);
    const nights = context.nightsPerPeriod || cfg.params.nightsPerPeriod;
    const rng = context.rng || makeRng(1);
    const previous = context.previous;
    for (const phase of phases) {
      let score = rng() * 0.001;
      for (const side of ['S', 'X']) {
        const critical = side === 'S' ? 'S1' : 'X1';
        const teachers = teacherGroup(cfg, side);
        const predicted = teachers.map(person => counts[person.id][critical]);
        for (let parity = 0; parity < 2; parity++) {
          const active = sidePeople(cfg, side).filter(person => (phase.bits[person.id] === 0) === (parity === 0));
          const activeTeachers = active.filter(isTeacher);
          if (activeTeachers.length === 1) predicted[teachers.indexOf(activeTeachers[0])] += nights / 2;
          else if (activeTeachers.length === 2) {
            predicted[teachers.indexOf(activeTeachers[0])] += nights / 4;
            predicted[teachers.indexOf(activeTeachers[1])] += nights / 4;
          }
          const jPeople = sidePeople(cfg, side).filter(person => !active.includes(person));
          const youngOnJ = jPeople.filter(person => person.qualification === '放单不足三年').length;
          const criticalHolderOptions = active.filter(person => person.codes.includes(side === 'S' ? 'S2' : 'X2') && person.qualification === '放单不足三年');
          if (youngOnJ >= 2 && criticalHolderOptions.length) score += 80 * youngOnJ;
          if (previous) {
            for (const person of active) {
              const previousCode = codeMap(cfg)[personCodeOnNight(previous, person.id)];
              if (previousCode && previousCode.family === side) score += previousCode.big ? 500 : 30;
            }
          }
        }
        score += pairCost(predicted) * 12;
      }
      phase.score = score;
    }
    return phases.sort((a, b) => a.score - b.score);
  }

  function assignmentAllowed(cfg, person, code, previousNight, allowPhaseRotation = false) {
    if (!person || !code) return false;
    if (cfg.rules.enforceQualifications && !person.codes.includes(code.id)) return false;
    if (isFixed(cfg, person) && person.fixedCode !== code.id) return false;
    if (cfg.rules.requireTeacherForCritical && (code.id === 'S1' || code.id === 'X1') && !isTeacher(person)) return false;
    if (!previousNight) return true;
    const previousId = personCodeOnNight(previousNight, person.id);
    const previous = codeMap(cfg)[previousId];
    if (!previous) return true;
    const yeException = isYeQingX3(cfg, person, previousId, code.id);
    if (cfg.rules.strictAlternation && !isFixed(cfg, person) && !yeException && !allowPhaseRotation) {
      const previousFamily = previous.family === 'J' ? 'J' : previous.family;
      const currentFamily = code.family === 'J' ? 'J' : code.family;
      if (previousFamily === currentFamily) return false;
    }
    if (cfg.rules.noConsecutiveSameCode && !isFixed(cfg, person) && previous.group === code.group && !yeException && !(allowPhaseRotation && previous.family === 'J' && code.family === 'J')) return false;
    if (cfg.rules.noConsecutiveBig && previous.big && code.big) return false;
    if (cfg.rules.noConsecutiveSmall && previous.small && code.small && !yeException) return false;
    return true;
  }

  function pairAllowed(cfg, assignments, people, partner) {
    const first = people[assignments[partner.a]];
    const second = people[assignments[partner.b]];
    if (!first || !second) return true;
    const pair = [first, second];
    if (cfg.rules.forbidYoungYoung && pair.every(person => person.qualification === '放单不足三年')) return false;
    if (cfg.rules.forbidYoungSemi && pair.some(person => person.qualification === '放单不足三年') && pair.some(person => person.qualification === '半放单')) return false;
    if (cfg.rules.forbidSemiSemi && pair.every(person => person.qualification === '半放单')) return false;
    if (cfg.rules.enforceExactlyOneTeacher && partner.exactlyOneTeacher && pair.filter(isTeacher).length !== 1) return false;
    return true;
  }

  function partnersAllowed(cfg, assignments, people) {
    return canonicalPartners(cfg).every(partner => pairAllowed(cfg, assignments, people, partner));
  }

  function assignmentScore(cfg, counts, person, code) {
    const eligible = cfg.people.filter(item => item.codes.includes(code.id));
    const codeValues = eligible.map(item => counts[item.id][code.id]);
    let score = incrementCost(codeValues, eligible.indexOf(person)) * (cfg.rules.limitComfortableCodes && (code.id === 'J6' || code.id === 'J7') ? 800 : 3);
    const personValues = person.codes.map(codeId => counts[person.id][codeId]);
    score += incrementCost(personValues, person.codes.indexOf(code.id)) * 1.5;
    if (isTeacher(person) && familyCode(code)) {
      const teachers = teacherGroup(cfg, code.family);
      if (code.big && cfg.rules.equalTeacherBigNights) {
        const bigCodes = sideCodes(cfg, code.family).filter(codeId => codeMap(cfg)[codeId].big);
        const values = teachers.map(teacher => sum(bigCodes.map(codeId => counts[teacher.id][codeId])));
        score += incrementCost(values, teachers.indexOf(person)) * 700;
      }
      if (code.id === 'S1' || code.id === 'X1') {
        const values = teachers.map(teacher => counts[teacher.id][code.id]);
        score += incrementCost(values, teachers.indexOf(person)) * 80;
      }
    }
    return score;
  }

  function criticalTargetsForPhase(cfg, phase, counts, nightsPerPeriod) {
    const targets = {};
    for (const side of ['S', 'X']) {
      const critical = side === 'S' ? 'S1' : 'X1';
      for (let parity = 0; parity < 2; parity++) {
        const teachers = activePeopleForPhase(cfg, phase, side, parity).filter(isTeacher);
        if (teachers.length === 1) targets[teachers[0].id] = counts[teachers[0].id][critical] + nightsPerPeriod / 2;
        else if (teachers.length === 2) for (const teacher of teachers) targets[teacher.id] = counts[teacher.id][critical] + nightsPerPeriod / 4;
      }
    }
    return targets;
  }

  function activePeopleForPhase(cfg, phase, side, parity) {
    return sidePeople(cfg, side).filter(person => {
      if (isFixed(cfg, person)) {
        const fixed = codeMap(cfg)[person.fixedCode];
        return fixed && fixed.family === side;
      }
      return (phase[person.id] === 0) === (parity === 0);
    });
  }

  function familyCandidates(cfg, context, side, active, parity) {
    const codes = codeMap(cfg);
    const people = personMap(cfg);
    const codesToPlace = sideCodes(cfg, side);
    const critical = side === 'S' ? 'S1' : 'X1';
    const orderedCodes = [critical, ...codesToPlace.filter(code => code !== critical && codes[code].big), ...codesToPlace.filter(code => code !== critical && !codes[code].big)];
    const activeTeachers = active.filter(isTeacher);
    const results = [];
    const assignments = Object.assign({}, context.baseAssignments || {});
    let score = 0;
    function visit(codeIndex, remaining) {
      if (codeIndex === orderedCodes.length) {
        if (!partnersAllowed(cfg, assignments, people)) return;
        results.push({ assignments: clone(assignments), score });
        return;
      }
      const code = codes[orderedCodes[codeIndex]];
      for (const person of shuffled(remaining, context.rng)) {
        if (context.criticalTargets && context.criticalTargets[person.id] != null && context.counts[person.id][code.id] >= context.criticalTargets[person.id]) continue;
        if (cfg.rules.equalTeacherBigNights && code.big && activeTeachers.length === 2 && !isTeacher(person) && !context.allowPhaseRotation) continue;
        if (!assignmentAllowed(cfg, person, code, context.previous, context.allowPhaseRotation)) continue;
        assignments[code.id] = person.id;
        const delta = assignmentScore(cfg, context.counts, person, code);
        score += delta;
        visit(codeIndex + 1, remaining.filter(item => item !== person));
        score -= delta;
        delete assignments[code.id];
      }
    }
    visit(0, active);
    return results;
  }

  function structuralAllowance(cfg, person, nightsPerPeriod) {
    const codes = codeMap(cfg);
    const eligibleJ = person.codes.filter(code => codes[code] && codes[code].family === 'J').length;
    return Math.max(0, Math.ceil(nightsPerPeriod / 2) - eligibleJ);
  }

  function jCandidates(cfg, context, familyCandidate) {
    const codes = codeMap(cfg);
    const people = personMap(cfg);
    const assignments = clone(familyCandidate.assignments);
    const assigned = new Set(Object.values(assignments));
    const jPeople = cfg.people.filter(person => !assigned.has(person.id));
    const solutions = [];
    let bestScore = Infinity;
    let visited = 0;
    const repeats = {};

    function visit(remaining, score) {
      if (score >= bestScore && solutions.length >= 4) return;
      if (++visited > 5000) return;
      if (!remaining.length) {
        if (!partnersAllowed(cfg, assignments, people)) return;
        const avoidable = Object.keys(repeats).reduce((total, personId) => {
          const person = people[personId];
          return total + (structuralAllowance(cfg, person, context.nightsPerPeriod) === 0 ? repeats[personId] : 0);
        }, 0);
        const finalScore = score + avoidable * 10000;
        if (solutions.length < 4 || finalScore < bestScore) {
          solutions.push({ assignments: clone(assignments), score: finalScore, repeats: clone(repeats) });
          solutions.sort((a, b) => a.score - b.score);
          if (solutions.length > 4) solutions.pop();
          bestScore = solutions[solutions.length - 1].score;
        }
        return;
      }
      let chosen = null;
      let chosenOptions = null;
      for (const person of remaining) {
        const options = [];
        for (const codeId of person.codes) {
          const code = codes[codeId];
          if (!code || code.family !== 'J') continue;
          const plannedComfort = context.comfortPlan && context.comfortPlan[context.nightInPeriod];
          if (plannedComfort && plannedComfort[codeId] && plannedComfort[codeId] !== person.id) continue;
          if (assignments[codeId]) continue;
          if (isFixed(cfg, person) && person.fixedCode !== codeId) continue;
          if (!assignmentAllowed(cfg, person, code, context.previous, context.allowPhaseRotation)) continue;
          const duplicate = (context.usedJ[person.id][codeId] || 0) > 0;
          if (duplicate && cfg.rules.limitComfortableCodes && (codeId === 'J6' || codeId === 'J7')) continue;
          const allowance = structuralAllowance(cfg, person, context.nightsPerPeriod);
          const currentRepeats = context.repeats[person.id] + (repeats[person.id] || 0);
          let allowed = !duplicate;
          if (duplicate && context.relaxLevel === 0) allowed = currentRepeats < allowance;
          if (duplicate && context.relaxLevel === 1) allowed = person.id === context.relaxPerson || currentRepeats < allowance;
          if (duplicate && context.relaxLevel >= 2) allowed = true;
          if (!allowed) continue;
          assignments[codeId] = person.id;
          const partnerOk = partnersAllowed(cfg, assignments, people);
          delete assignments[codeId];
          if (!partnerOk) continue;
          const delta = assignmentScore(cfg, context.counts, person, code) + (duplicate ? 1200 : 0);
          options.push({ person, code, duplicate, delta });
        }
        if (!options.length) return;
        if (!chosen || options.length < chosenOptions.length) {
          chosen = person;
          chosenOptions = options;
        }
      }
      chosenOptions.sort((a, b) => a.delta - b.delta || (context.rng() - 0.5));
      for (const option of chosenOptions) {
        assignments[option.code.id] = chosen.id;
        if (option.duplicate) repeats[chosen.id] = (repeats[chosen.id] || 0) + 1;
        visit(remaining.filter(person => person !== chosen), score + option.delta);
        if (option.duplicate) repeats[chosen.id]--;
        delete assignments[option.code.id];
      }
    }
    visit(jPeople, familyCandidate.score);
    return solutions;
  }

  function nightCandidates(cfg, context) {
    const parity = context.nightInPeriod % 2;
    const sActive = activePeopleForPhase(cfg, context.phase, 'S', parity);
    const xActive = activePeopleForPhase(cfg, context.phase, 'X', parity);
    if (sActive.length !== 3 || xActive.length !== 3) return [];
    const sCandidates = familyCandidates(cfg, context, 'S', sActive, parity);
    const xCandidates = familyCandidates(cfg, context, 'X', xActive, parity);
    const candidates = [];
    for (const sCandidate of sCandidates) {
      for (const xCandidate of xCandidates) {
        const combined = {
          assignments: Object.assign({}, sCandidate.assignments, xCandidate.assignments),
          score: sCandidate.score + xCandidate.score
        };
        if (!partnersAllowed(cfg, combined.assignments, personMap(cfg))) continue;
        candidates.push(...jCandidates(cfg, context, combined));
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates.slice(0, context.candidateLimit || 60);
  }

  function createPeriodContext(cfg, counts, phase, previous, period, nightsPerPeriod, rng, deadline, relaxLevel) {
    const people = cfg.people;
    const eligible = people.filter(person => !isFixed(cfg, person) && structuralAllowance(cfg, person, nightsPerPeriod) === 0);
    eligible.sort((a, b) => a.codes.length - b.codes.length);
    return {
      phase, previous, period, nightsPerPeriod, rng, deadline, relaxLevel,
      relaxPerson: eligible.length ? eligible[0].id : null,
      counts,
      usedJ: Object.fromEntries(people.map(person => [person.id, {}])),
      repeats: Object.fromEntries(people.map(person => [person.id, 0])),
      nightInPeriod: 0
    };
  }

  function applyCandidate(context, candidate) {
    for (const codeId of Object.keys(candidate.assignments)) {
      const personId = candidate.assignments[codeId];
      context.counts[personId][codeId]++;
    }
    for (const personId of Object.keys(context.usedJ)) {
      const codeId = personCodeOnNight({ assignments: candidate.assignments }, personId);
      if (codeId && codeId[0] === 'J') {
        if (context.usedJ[personId][codeId]) context.repeats[personId]++;
        context.usedJ[personId][codeId] = (context.usedJ[personId][codeId] || 0) + 1;
      }
    }
  }

  function undoCandidate(context, candidate) {
    for (const codeId of Object.keys(candidate.assignments)) {
      const personId = candidate.assignments[codeId];
      context.counts[personId][codeId]--;
    }
    for (const personId of Object.keys(context.usedJ)) {
      const codeId = personCodeOnNight({ assignments: candidate.assignments }, personId);
      if (codeId && codeId[0] === 'J') {
        context.usedJ[personId][codeId]--;
        const candidateRepeats = candidate.repeats[personId] || 0;
        if (candidateRepeats) context.repeats[personId] -= candidateRepeats;
      }
    }
  }

  function periodValidation(cfg, rows, previous) {
    const report = validate(cfg, previous ? [previous, ...rows] : rows);
    return {
      avoidable: report.violations.filter(item => item.rule === '期内 J 码不重样').length,
      other: report.violations.filter(item => item.rule !== '期内 J 码不重样').length
    };
  }

  function repairPeriod(cfg, rows, previous, alternatives) {
    for (let step = 0; step < 80; step++) {
      const current = periodValidation(cfg, rows, previous);
      if (current.other) return false;
      if (current.avoidable === 0) return true;
      let improved = false;
      for (let index = 0; index < rows.length && !improved; index++) {
        const jCodes = cfg.codes.filter(code => code.family === 'J').map(code => code.id);
        for (let firstIndex = 0; firstIndex < jCodes.length && !improved; firstIndex++) {
          for (let secondIndex = firstIndex + 1; secondIndex < jCodes.length && !improved; secondIndex++) {
            const firstCode = jCodes[firstIndex];
            const secondCode = jCodes[secondIndex];
            const snapshot = clone(rows[index].assignments);
            const swapRows = previous ? [previous, ...rows] : rows;
            const swapIndex = previous ? index + 1 : index;
            if (!swapAllowed(cfg, swapRows, swapIndex, firstCode, secondCode)) continue;
            const next = periodValidation(cfg, rows, previous);
            if (next.other === 0 && next.avoidable < current.avoidable) improved = true;
            else rows[index].assignments = snapshot;
          }
        }
      }
      if (improved) continue;
      for (let index = 0; index < rows.length && !improved; index++) {
        const snapshot = clone(rows[index].assignments);
        for (const candidate of alternatives[index] || []) {
          if (candidate.assignments.S1 !== snapshot.S1 || candidate.assignments.X1 !== snapshot.X1) continue;
          rows[index].assignments = clone(candidate.assignments);
          const next = periodValidation(cfg, rows, previous);
          if (next.other === 0 && next.avoidable < current.avoidable) {
            improved = true;
            break;
          }
        }
        if (!improved) rows[index].assignments = snapshot;
      }
      if (!improved) return false;
    }
    return periodValidation(cfg, rows, previous).avoidable === 0;
  }

  function planComfortablePeriod(cfg, phase, counts, targets, nightsPerPeriod) {
    const plan = Array.from({ length: nightsPerPeriod }, () => ({}));
    const used = { J6: new Set(), J7: new Set() };
    const partnerCache = {};
    function partnerOptions(side, codeId, parity) {
      const key = `${side}-${parity}`;
      if (!partnerCache[key]) {
        const active = activePeopleForPhase(cfg, phase, side, parity);
        const candidates = familyCandidates(cfg, { counts, previous: null, rng: () => 0.5, baseAssignments: {} }, side, active, parity);
        partnerCache[key] = [...new Set(candidates.map(candidate => candidate.assignments[codeId]))];
      }
      return partnerCache[key];
    }
    function compatibleWithPartners(codeId, personId, nightIndex) {
      const parity = nightIndex % 2;
      return canonicalPartners(cfg).filter(partner => partner.a === codeId || partner.b === codeId).every(partner => {
        const otherCode = partner.a === codeId ? partner.b : partner.a;
        const side = codeMap(cfg)[otherCode].family;
        return partnerOptions(side, otherCode, parity).some(otherId => pairAllowed(cfg, { [codeId]: personId, [otherCode]: otherId }, personMap(cfg), partner));
      });
    }
    function visitNight(nightIndex) {
      if (nightIndex === nightsPerPeriod) return true;
      const active = new Set([
        ...activePeopleForPhase(cfg, phase, 'S', nightIndex % 2),
        ...activePeopleForPhase(cfg, phase, 'X', nightIndex % 2)
      ].map(person => person.id));
      const available = cfg.people.filter(person => !active.has(person.id) && !isFixed(cfg, person));
      const assignments = {};
      function assignCode(codeIndex) {
        if (codeIndex === 2) {
          plan[nightIndex] = clone(assignments);
          return visitNight(nightIndex + 1);
        }
        const codeId = ['J6', 'J7'][codeIndex];
        const candidates = available.filter(person => person.codes.includes(codeId) && !used[codeId].has(person.id) &&
          compatibleWithPartners(codeId, person.id, nightIndex) &&
          !Object.values(assignments).includes(person.id));
        candidates.sort((a, b) => counts[a.id][codeId] - counts[b.id][codeId] || a.id.localeCompare(b.id));
        for (const person of candidates) {
          assignments[codeId] = person.id;
          used[codeId].add(person.id);
          counts[person.id][codeId]++;
          if (assignCode(codeIndex + 1)) return true;
          counts[person.id][codeId]--;
          used[codeId].delete(person.id);
          delete assignments[codeId];
        }
        return false;
      }
      return assignCode(0);
    }
    return visitNight(0) ? plan : null;
  }

  function* buildPeriod(cfg, options) {
    const comfortPlan = cfg.rules.limitComfortableCodes ? planComfortablePeriod(cfg, options.phase, options.counts, options.comfortTargets, options.nightsPerPeriod) : null;
    if (cfg.rules.limitComfortableCodes && !comfortPlan) return null;
    const reusePreviousPeriod = () => {
      if ((!cfg.rules.strictAlternation && !cfg.rules.equalTeacherBigNights) || (cfg.rules.strictAlternation && cfg.rules.rotateCriticalTeacherPhases) || !options.previousPeriod || options.previousPeriod.length !== options.nightsPerPeriod) return null;
      const reused = options.previousPeriod.map((night, nightInPeriod) => ({
        index: options.startIndex + nightInPeriod,
        period: options.period,
        nightInPeriod: nightInPeriod + 1,
        date: addDays(options.startDate, nightInPeriod),
        assignments: clone(night.assignments)
      }));
      const report = validate(cfg, options.previous ? [options.previous, ...reused] : reused);
      if (report.violations.length) return null;
      for (const night of reused) for (const codeId of Object.keys(night.assignments)) options.counts[night.assignments[codeId]][codeId]++;
      return reused;
    };
    if (Date.now() + 200 >= options.deadline) {
      const reused = reusePreviousPeriod();
      if (reused) return reused;
    }
    if (options.allowPhaseRotation) options.comfortPlan = comfortPlan;
    const table = [];
    for (let parity = 0; parity < 2; parity++) {
      const context = createPeriodContext(cfg, options.counts, options.phase, parity === 0 ? options.previous : null, options.period, options.nightsPerPeriod, options.rng, options.deadline, 2);
      context.nightInPeriod = parity;
      context.allowPhaseRotation = Boolean(options.allowPhaseRotation && parity === 0);
      context.criticalTargets = options.allowPhaseRotation ? null : criticalTargetsForPhase(cfg, options.phase, options.counts, options.nightsPerPeriod);
      context.comfortTargets = options.comfortTargets;
      context.comfortPlan = comfortPlan;
      context.candidateLimit = 200;
      table[parity] = nightCandidates(cfg, context);
    }
    const rows = [];
    const usedJ = Object.fromEntries(cfg.people.map(person => [person.id, {}]));
    const repeats = Object.fromEntries(cfg.people.map(person => [person.id, 0]));
    let nodes = 0;

    function candidateAllowed(candidate) {
      for (const person of cfg.people) {
        if (isFixed(cfg, person)) continue;
        const codeId = personCodeOnNight(candidate, person.id);
        if (!codeId || codeId[0] !== 'J') continue;
        if (!usedJ[person.id][codeId]) continue;
        if (cfg.rules.limitComfortableCodes && (codeId === 'J6' || codeId === 'J7')) return false;
        const allowance = structuralAllowance(cfg, person, options.nightsPerPeriod);
        if (options.relaxLevel === 0 && repeats[person.id] >= allowance) return false;
        if (options.relaxLevel === 1 && person.id !== contextRelaxPerson(cfg, options.nightsPerPeriod) && repeats[person.id] >= allowance) return false;
      }
      return true;
    }

    function apply(candidate) {
      for (const codeId of Object.keys(candidate.assignments)) options.counts[candidate.assignments[codeId]][codeId]++;
      for (const person of cfg.people) {
        const codeId = personCodeOnNight(candidate, person.id);
        if (!codeId || codeId[0] !== 'J') continue;
        if (usedJ[person.id][codeId]) repeats[person.id]++;
        usedJ[person.id][codeId] = (usedJ[person.id][codeId] || 0) + 1;
      }
    }

    function undo(candidate) {
      for (const codeId of Object.keys(candidate.assignments)) options.counts[candidate.assignments[codeId]][codeId]--;
      for (const person of cfg.people) {
        const codeId = personCodeOnNight(candidate, person.id);
        if (!codeId || codeId[0] !== 'J') continue;
        if (usedJ[person.id][codeId] > 1) repeats[person.id]--;
        usedJ[person.id][codeId]--;
      }
    }

    function* search(nightInPeriod) {
      if (nightInPeriod === options.nightsPerPeriod) return true;
      if (Date.now() > options.deadline) {
        const error = new Error('PHASE_TIMEOUT');
        error.timeout = true;
        throw error;
      }
      const candidates = table[nightInPeriod % 2].slice();
      if (cfg.rules.limitComfortableCodes) {
        const comfortScore = candidate => ['J6', 'J7'].reduce((score, codeId) => {
          const personId = candidate.assignments[codeId];
          const eligible = cfg.people.filter(person => person.codes.includes(codeId));
          return score + incrementCost(eligible.map(person => options.counts[person.id][codeId]), eligible.findIndex(person => person.id === personId));
        }, 0);
        candidates.sort((a, b) => comfortScore(a) - comfortScore(b));
      }
      yield { type: 'night', period: options.period, night: nightInPeriod + 1, candidates: candidates.length, relaxLevel: options.relaxLevel };
      for (const candidate of candidates) {
        if (++nodes % 200 === 0 && Date.now() > options.deadline) {
          const error = new Error('PHASE_TIMEOUT');
          error.timeout = true;
          throw error;
        }
        if (!candidateAllowed(candidate)) continue;
        apply(candidate);
        rows.push({
          index: options.startIndex + nightInPeriod,
          period: options.period,
          nightInPeriod: nightInPeriod + 1,
          date: addDays(options.startDate, nightInPeriod),
          assignments: clone(candidate.assignments)
        });
        if (yield* search(nightInPeriod + 1)) return true;
        rows.pop();
        undo(candidate);
      }
      return false;
    }

    let success = false;
    try {
      success = yield* search(0);
    } catch (error) {
      for (let index = rows.length - 1; index >= 0; index--) undo({ assignments: rows[index].assignments });
      const reused = reusePreviousPeriod();
      if (reused) return reused;
      throw error;
    }
    if (success) return rows;
    const reused = reusePreviousPeriod();
    if (reused) return reused;
    if (options.allowBacktrack) return yield* buildPeriodLegacy(cfg, options);
    return null;
  }

  function contextRelaxPerson(cfg, nightsPerPeriod) {
    const eligible = cfg.people.filter(person => !isFixed(cfg, person) && structuralAllowance(cfg, person, nightsPerPeriod) === 0);
    eligible.sort((a, b) => a.codes.length - b.codes.length);
    return eligible.length ? eligible[0].id : null;
  }

  function* buildPeriodLegacy(cfg, options) {
    const fastContext = createPeriodContext(cfg, options.counts, options.phase, options.previous, options.period, options.nightsPerPeriod, options.rng, options.deadline, 2);
    fastContext.criticalTargets = options.allowPhaseRotation ? null : criticalTargetsForPhase(cfg, options.phase, options.counts, options.nightsPerPeriod);
    fastContext.comfortTargets = options.comfortTargets;
    fastContext.comfortPlan = options.comfortPlan;
    const fastRows = [];
    const alternatives = [];
    let fastComplete = true;
    for (let nightInPeriod = 0; nightInPeriod < options.nightsPerPeriod; nightInPeriod++) {
      if (Date.now() > options.deadline) { fastComplete = false; break; }
      fastContext.nightInPeriod = nightInPeriod;
      fastContext.allowPhaseRotation = Boolean(options.allowPhaseRotation && nightInPeriod === 0);
      fastContext.previous = nightInPeriod ? fastRows[nightInPeriod - 1] : options.previous;
      const candidates = nightCandidates(cfg, fastContext);
      yield { type: 'night', period: options.period, night: nightInPeriod + 1, candidates: candidates.length, relaxLevel: options.relaxLevel };
      if (!candidates.length) { fastComplete = false; break; }
      const candidate = candidates[0];
      alternatives.push(candidates);
      applyCandidate(fastContext, candidate);
      fastRows.push({
        index: options.startIndex + nightInPeriod,
        period: options.period,
        nightInPeriod: nightInPeriod + 1,
        date: addDays(options.startDate, nightInPeriod),
        assignments: clone(candidate.assignments)
      });
    }
    if (fastComplete && repairPeriod(cfg, fastRows, options.previous, alternatives)) {
      for (let index = 0; index < fastRows.length; index++) {
        const original = alternatives[index][0].assignments;
        for (const codeId of Object.keys(original)) {
          const before = original[codeId];
          const after = fastRows[index].assignments[codeId];
          if (before !== after) {
            options.counts[before][codeId]--;
            options.counts[after][codeId]++;
          }
        }
      }
      return fastRows;
    }
    for (let index = fastRows.length - 1; index >= 0; index--) {
      undoCandidate(fastContext, alternatives[index][0]);
    }
    if (!options.allowBacktrack) return null;

    const context = createPeriodContext(cfg, options.counts, options.phase, options.previous, options.period, options.nightsPerPeriod, options.rng, options.deadline, options.relaxLevel);
    context.criticalTargets = options.allowPhaseRotation ? null : criticalTargetsForPhase(cfg, options.phase, options.counts, options.nightsPerPeriod);
    context.comfortTargets = options.comfortTargets;
    context.comfortPlan = options.comfortPlan;
    const rows = [];
    let nodes = 0;
    function* search(nightInPeriod, previous) {
      if (nightInPeriod === options.nightsPerPeriod) return true;
      if (Date.now() > context.deadline) {
        const error = new Error('PHASE_TIMEOUT');
        error.timeout = true;
        throw error;
      }
      context.nightInPeriod = nightInPeriod;
      context.allowPhaseRotation = Boolean(options.allowPhaseRotation && nightInPeriod === 0);
      context.previous = previous;
      const candidates = nightCandidates(cfg, context);
      yield { type: 'night', period: options.period, night: nightInPeriod + 1, candidates: candidates.length, relaxLevel: options.relaxLevel };
      for (const candidate of candidates) {
        if (++nodes % 100 === 0 && Date.now() > context.deadline) {
          const error = new Error('PHASE_TIMEOUT');
          error.timeout = true;
          throw error;
        }
        applyCandidate(context, candidate);
        const night = {
          index: options.startIndex + nightInPeriod,
          period: options.period,
          nightInPeriod: nightInPeriod + 1,
          date: addDays(options.startDate, nightInPeriod),
          assignments: clone(candidate.assignments)
        };
        rows.push(night);
        if (yield* search(nightInPeriod + 1, night)) return true;
        rows.pop();
        undoCandidate(context, candidate);
      }
      return false;
    }
    const success = yield* search(0, options.previous);
    return success ? rows : null;
  }

  function swapAllowed(cfg, nights, index, firstCode, secondCode) {
    const night = nights[index];
    const people = personMap(cfg);
    const codes = codeMap(cfg);
    const first = people[night.assignments[firstCode]];
    const second = people[night.assignments[secondCode]];
    if (!first || !second || first === second) return false;
    const nextAssignments = clone(night.assignments);
    nextAssignments[firstCode] = second.id;
    nextAssignments[secondCode] = first.id;
    if (!partnersAllowed(cfg, nextAssignments, people)) return false;
    for (const [person, code] of [[first, codes[secondCode]], [second, codes[firstCode]]]) {
      if (!assignmentAllowed(cfg, person, code, nights[index - 1])) return false;
      if (nights[index + 1]) {
        const nextPersonCode = codes[personCodeOnNight(nights[index + 1], person.id)];
        const synthetic = { assignments: {} };
        synthetic.assignments[code.id] = person.id;
        if (!assignmentAllowed(cfg, person, nextPersonCode, synthetic)) return false;
      }
    }
    night.assignments = nextAssignments;
    return true;
  }

  function balanceTeacherBig(cfg, nights) {
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (let index = 0; index < nights.length; index++) {
        for (const side of ['S', 'X']) {
          if (!cfg.rules.equalTeacherBigNights) continue;
          const teachers = teacherGroup(cfg, side);
          const bigCodes = side === 'S' ? ['S1', 'S2'] : ['X1', 'X2'];
          const secondBig = bigCodes[1];
          const small = side === 'S' ? 'S3' : 'X3';
          const values = () => teachers.map(person => nights.filter(night => bigCodes.some(code => night.assignments[code] === person.id)).length);
          const deficit = counts => sum(counts.map(value => Math.max(...counts) - value));
          const before = values();
          const snapshot = clone(nights[index].assignments);
          if (swapAllowed(cfg, nights, index, secondBig, small)) {
            const after = values();
            if (deficit(after) < deficit(before)) changed = true;
            else nights[index].assignments = snapshot;
          }
        }
      }
      if (!changed) break;
    }
  }

  function balanceCriticalCodes(cfg, nights) {
    for (const side of ['S', 'X']) {
      const critical = side === 'S' ? 'S1' : 'X1';
      const secondBig = side === 'S' ? 'S2' : 'X2';
      const teachers = teacherGroup(cfg, side);
      const values = () => teachers.map(person => nights.filter(night => night.assignments[critical] === person.id).length);
      const canRotate = cfg.rules.rotateCriticalTeacherPhases || !cfg.rules.strictAlternation;
      if (!canRotate) continue;
      const seen = new Set();
      let bestCost = pairCost(values());
      let bestAssignments = nights.map(night => clone(night.assignments));

      function search(depth) {
        const currentValues = values();
        const currentCost = pairCost(currentValues);
        if (currentCost < bestCost) {
          bestCost = currentCost;
          bestAssignments = nights.map(night => clone(night.assignments));
        }
        if (currentCost === 0) return true;
        if (depth >= 12) return false;
        const signature = currentValues.join(',');
        if (seen.has(signature)) return false;
        seen.add(signature);
        const actions = [];
        for (let index = 0; index < nights.length; index++) {
          const first = personMap(cfg)[nights[index].assignments[critical]];
          const second = personMap(cfg)[nights[index].assignments[secondBig]];
          if (!isTeacher(first) || !isTeacher(second)) continue;
          const snapshot = clone(nights[index].assignments);
          if (!swapAllowed(cfg, nights, index, critical, secondBig)) continue;
          const after = values();
          actions.push({ index, snapshot, cost: pairCost(after), signature: after.join(',') });
          nights[index].assignments = snapshot;
        }
        actions.sort((a, b) => a.cost - b.cost);
        for (const action of actions) {
          if (seen.has(action.signature)) continue;
          if (!swapAllowed(cfg, nights, action.index, critical, secondBig)) continue;
          if (search(depth + 1)) return true;
          nights[action.index].assignments = action.snapshot;
        }
        return false;
      }

      search(0);
      if (pairCost(values()) !== 0) {
        for (let index = 0; index < nights.length; index++) nights[index].assignments = bestAssignments[index];
      }
    }
  }

  function boundaryPhasePossible(cfg, phase, previous, counts, rng) {
    if (!previous) return true;
    for (const side of ['S', 'X']) {
      const active = activePeopleForPhase(cfg, phase, side, 0);
      if (active.length !== 3) return false;
      const candidates = familyCandidates(cfg, { counts, previous, rng, baseAssignments: {} }, side, active, 0);
      if (!candidates.length) return false;
    }
    return true;
  }

  function normalizeHistory(cfg, history) {
    return (history || []).map((night, index) => ({
      index,
      period: night.period == null ? Math.floor(index / cfg.params.nightsPerPeriod) : night.period,
      nightInPeriod: night.nightInPeriod || index % cfg.params.nightsPerPeriod + 1,
      date: night.date,
      assignments: clone(night.assignments)
    }));
  }

  const DEFAULT_PERIOD_TEMPLATE = [
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P08","X2":"P07","X3":"P12","J5":"P13","J7":"P06","J2":"P11","J6":"P10","J3":"P02","J1":"P03","J4":"P09"},
    {"S1":"P03","S2":"P02","S3":"P06","X1":"P09","X2":"P11","X3":"P10","J5":"P13","J6":"P12","J2":"P05","J7":"P04","J3":"P01","J1":"P07","J4":"P08"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P07","X2":"P08","X3":"P12","J5":"P13","J3":"P06","J6":"P11","J1":"P10","J4":"P02","J7":"P03","J2":"P09"},
    {"S1":"P02","S2":"P03","S3":"P06","X1":"P09","X2":"P10","X3":"P11","J5":"P13","J4":"P05","J1":"P12","J7":"P01","J3":"P04","J6":"P07","J2":"P08"},
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P07","X2":"P08","X3":"P12","J5":"P13","J2":"P06","J7":"P11","J4":"P10","J1":"P02","J3":"P03","J6":"P09"},
    {"S1":"P03","S2":"P02","S3":"P06","X1":"P09","X2":"P11","X3":"P10","J5":"P13","J7":"P12","J3":"P05","J1":"P04","J2":"P01","J4":"P07","J6":"P08"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P08","X2":"P07","X3":"P12","J5":"P13","J6":"P06","J3":"P11","J7":"P10","J2":"P02","J4":"P03","J1":"P09"},
    {"S1":"P02","S2":"P03","S3":"P06","X1":"P09","X2":"P10","X3":"P11","J5":"P13","J7":"P05","J6":"P12","J4":"P01","J2":"P04","J3":"P07","J1":"P08"}
  ];

  const DEFAULT_BALANCED_TEMPLATE = [
    {"S1":"P01","S2":"P03","S3":"P06","X1":"P09","X2":"P07","X3":"P11","J5":"P13","J4":"P05","J1":"P12","J3":"P02","J7":"P08","J2":"P04","J6":"P10"},
    {"S1":"P02","S2":"P04","S3":"P05","X1":"P08","X2":"P10","X3":"P12","J5":"P13","J4":"P06","J3":"P11","J1":"P01","J2":"P03","J7":"P07","J6":"P09"},
    {"S1":"P03","S2":"P06","S3":"P01","X1":"P07","X2":"P11","X3":"P09","J5":"P13","J7":"P12","J3":"P05","J1":"P04","J4":"P10","J2":"P02","J6":"P08"},
    {"S1":"P02","S2":"P05","S3":"P04","X1":"P08","X2":"P10","X3":"P12","J5":"P13","J2":"P06","J6":"P11","J3":"P01","J1":"P03","J4":"P07","J7":"P09"},
    {"S1":"P01","S2":"P06","S3":"P03","X1":"P09","X2":"P11","X3":"P07","J5":"P13","J6":"P12","J2":"P05","J4":"P04","J1":"P10","J7":"P02","J3":"P08"},
    {"S1":"P02","S2":"P04","S3":"P05","X1":"P08","X2":"P10","X3":"P12","J5":"P13","J3":"P06","J4":"P11","J2":"P01","J7":"P03","J6":"P07","J1":"P09"},
    {"S1":"P03","S2":"P01","S3":"P06","X1":"P07","X2":"P09","X3":"P11","J5":"P13","J7":"P05","J1":"P12","J4":"P02","J6":"P04","J2":"P08","J3":"P10"},
    {"S1":"P02","S2":"P05","S3":"P04","X1":"P08","X2":"P10","X3":"P12","J5":"P13","J7":"P06","J2":"P11","J4":"P01","J6":"P03","J1":"P07","J3":"P09"},
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P07","X2":"P11","X3":"P08","J5":"P13","J2":"P06","J6":"P12","J4":"P09","J7":"P10","J1":"P02","J3":"P03"},
    {"S1":"P03","S2":"P06","S3":"P02","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J6":"P05","J7":"P11","J1":"P01","J3":"P04","J2":"P07","J4":"P08"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P08","X2":"P07","X3":"P11","J5":"P13","J7":"P12","J6":"P06","J3":"P02","J4":"P03","J1":"P09","J2":"P10"},
    {"S1":"P02","S2":"P03","S3":"P06","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J3":"P05","J4":"P11","J7":"P04","J6":"P01","J1":"P07","J2":"P08"},
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P07","X2":"P11","X3":"P08","J5":"P13","J1":"P12","J3":"P06","J4":"P10","J6":"P02","J7":"P03","J2":"P09"},
    {"S1":"P02","S2":"P06","S3":"P03","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J2":"P05","J6":"P11","J4":"P04","J7":"P01","J3":"P07","J1":"P08"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P08","X2":"P07","X3":"P11","J5":"P13","J6":"P12","J4":"P06","J2":"P02","J1":"P03","J7":"P09","J3":"P10"},
    {"S1":"P03","S2":"P02","S3":"P06","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J4":"P05","J3":"P11","J1":"P04","J2":"P01","J7":"P07","J6":"P08"},
    {"S1":"P01","S2":"P05","S3":"P02","X1":"P07","X2":"P11","X3":"P12","J5":"P13","J7":"P06","J2":"P04","J1":"P08","J6":"P10","J3":"P03","J4":"P09"},
    {"S1":"P03","S2":"P06","S3":"P04","X1":"P08","X2":"P09","X3":"P10","J5":"P13","J7":"P12","J6":"P05","J2":"P11","J3":"P01","J1":"P02","J4":"P07"},
    {"S1":"P02","S2":"P01","S3":"P05","X1":"P07","X2":"P11","X3":"P12","J5":"P13","J4":"P06","J2":"P03","J7":"P08","J6":"P09","J3":"P04","J1":"P10"},
    {"S1":"P03","S2":"P04","S3":"P06","X1":"P09","X2":"P08","X3":"P10","J5":"P13","J1":"P12","J7":"P05","J3":"P11","J4":"P01","J6":"P02","J2":"P07"},
    {"S1":"P02","S2":"P05","S3":"P01","X1":"P07","X2":"P11","X3":"P12","J5":"P13","J2":"P06","J1":"P04","J7":"P10","J6":"P03","J4":"P08","J3":"P09"},
    {"S1":"P03","S2":"P04","S3":"P06","X1":"P08","X2":"P09","X3":"P10","J5":"P13","J6":"P12","J2":"P05","J7":"P11","J1":"P01","J4":"P02","J3":"P07"},
    {"S1":"P01","S2":"P02","S3":"P05","X1":"P07","X2":"P11","X3":"P12","J5":"P13","J3":"P06","J7":"P04","J4":"P10","J1":"P03","J6":"P08","J2":"P09"},
    {"S1":"P03","S2":"P06","S3":"P04","X1":"P09","X2":"P08","X3":"P10","J5":"P13","J1":"P12","J7":"P01","J2":"P02","J6":"P07","J3":"P05","J4":"P11"}
  ];

  const BALANCED_NO_CONSECUTIVE_TEMPLATE = [
    {"S1":"P02","S2":"P04","S3":"P01","X1":"P08","X2":"P11","X3":"P07","J5":"P13","J7":"P12","J4":"P05","J3":"P06","J6":"P10","J1":"P03","J2":"P09"},
    {"S1":"P03","S2":"P05","S3":"P06","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J7":"P11","J1":"P01","J4":"P02","J3":"P04","J2":"P07","J6":"P08"},
    {"S1":"P01","S2":"P04","S3":"P02","X1":"P07","X2":"P11","X3":"P08","J5":"P13","J6":"P12","J3":"P05","J4":"P06","J7":"P10","J2":"P03","J1":"P09"},
    {"S1":"P03","S2":"P06","S3":"P05","X1":"P09","X2":"P10","X3":"P07","J5":"P13","J4":"P11","J7":"P08","J3":"P01","J6":"P02","J1":"P12","J2":"P04"},
    {"S1":"P01","S2":"P04","S3":"P02","X1":"P07","X2":"P08","X3":"P11","J1":"P12","J5":"P13","J2":"P10","J7":"P05","J6":"P06","J3":"P03","J4":"P09"},
    {"S1":"P03","S2":"P06","S3":"P05","X1":"P09","X2":"P10","X3":"P08","J5":"P13","J2":"P11","J1":"P12","J3":"P02","J6":"P01","J7":"P04","J4":"P07"},
    {"S1":"P02","S2":"P04","S3":"P01","X1":"P08","X2":"P11","X3":"P07","J1":"P12","J5":"P13","J2":"P05","J7":"P06","J4":"P10","J6":"P03","J3":"P09"},
    {"S1":"P03","S2":"P05","S3":"P06","X1":"P09","X2":"P10","X3":"P12","J5":"P13","J3":"P11","J6":"P04","J4":"P08","J2":"P01","J1":"P02","J7":"P07"},
    {"S1":"P01","S2":"P06","S3":"P04","X1":"P08","X2":"P11","X3":"P09","J5":"P13","J6":"P12","J2":"P02","J1":"P07","J4":"P03","J7":"P05","J3":"P10"},
    {"S1":"P02","S2":"P05","S3":"P03","X1":"P07","X2":"P10","X3":"P12","J5":"P13","J2":"P06","J6":"P11","J1":"P04","J4":"P01","J3":"P08","J7":"P09"},
    {"S1":"P01","S2":"P06","S3":"P04","X1":"P08","X2":"P11","X3":"P09","J5":"P13","J2":"P05","J7":"P12","J1":"P10","J4":"P02","J6":"P03","J3":"P07"},
    {"S1":"P02","S2":"P05","S3":"P03","X1":"P07","X2":"P10","X3":"P12","J5":"P13","J7":"P06","J3":"P11","J4":"P04","J1":"P01","J2":"P08","J6":"P09"},
    {"S1":"P01","S2":"P06","S3":"P04","X1":"P09","X2":"P11","X3":"P08","J1":"P12","J5":"P13","J3":"P05","J2":"P03","J6":"P02","J4":"P07","J7":"P10"},
    {"S1":"P03","S2":"P05","S3":"P02","X1":"P07","X2":"P10","X3":"P09","J5":"P13","J6":"P06","J1":"P12","J3":"P01","J4":"P08","J2":"P04","J7":"P11"},
    {"S1":"P01","S2":"P06","S3":"P04","X1":"P09","X2":"P08","X3":"P11","J1":"P12","J5":"P13","J4":"P05","J7":"P02","J3":"P03","J6":"P07","J2":"P10"},
    {"S1":"P03","S2":"P05","S3":"P02","X1":"P07","X2":"P10","X3":"P08","J5":"P13","J3":"P06","J4":"P11","J2":"P09","J7":"P01","J6":"P04","J1":"P12"},
    {"S1":"P01","S2":"P04","S3":"P03","X1":"P08","X2":"P11","X3":"P10","J5":"P13","J4":"P06","J3":"P05","J6":"P09","J7":"P12","J1":"P02","J2":"P07"},
    {"S1":"P02","S2":"P06","S3":"P05","X1":"P09","X2":"P07","X3":"P12","J5":"P13","J7":"P11","J4":"P01","J1":"P03","J6":"P04","J2":"P08","J3":"P10"},
    {"S1":"P03","S2":"P04","S3":"P01","X1":"P08","X2":"P11","X3":"P10","J5":"P13","J6":"P12","J4":"P05","J3":"P06","J2":"P02","J7":"P07","J1":"P09"},
    {"S1":"P02","S2":"P05","S3":"P06","X1":"P07","X2":"P09","X3":"P12","J5":"P13","J2":"P11","J7":"P04","J6":"P10","J1":"P01","J4":"P03","J3":"P08"},
    {"S1":"P03","S2":"P04","S3":"P01","X1":"P08","X2":"P10","X3":"P11","J1":"P12","J5":"P13","J6":"P05","J2":"P06","J3":"P07","J4":"P02","J7":"P09"},
    {"S1":"P02","S2":"P06","S3":"P05","X1":"P07","X2":"P09","X3":"P12","J5":"P13","J4":"P11","J3":"P04","J1":"P10","J2":"P01","J7":"P03","J6":"P08"},
    {"S1":"P01","S2":"P04","S3":"P03","X1":"P08","X2":"P11","X3":"P10","J1":"P12","J5":"P13","J4":"P09","J2":"P05","J7":"P06","J3":"P02","J6":"P07"},
    {"S1":"P02","S2":"P05","S3":"P06","X1":"P09","X2":"P07","X3":"P12","J5":"P13","J3":"P11","J1":"P04","J4":"P10","J2":"P03","J7":"P08","J6":"P01"}
  ];

  function balancedSchedule(cfg, startDate, periodCount = 3) {
    const template = cfg.rules.noConsecutiveBig ? BALANCED_NO_CONSECUTIVE_TEMPLATE : DEFAULT_BALANCED_TEMPLATE;
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    let rows = null;
    for (const order of orders) {
      const candidate = Array.from({ length: periodCount * 8 }, (_, index) => ({
        index, period: Math.floor(index / 8), nightInPeriod: index % 8 + 1,
        date: addDays(startDate, index), assignments: clone(template[order[Math.floor(index / 8) % 3] * 8 + index % 8])
      }));
      if (!validate(cfg, candidate).violations.some(item => item.rule !== '舒适代码期限次')) {
        rows = candidate;
        break;
      }
    }
    if (!rows) {
      const candidate = Array.from({ length: periodCount * 8 }, (_, index) => ({
        index, period: Math.floor(index / 8), nightInPeriod: index % 8 + 1,
        date: addDays(startDate, index), assignments: clone(template[index % template.length])
      }));
      for (let index = 24; index < candidate.length; index += 8) {
        const snapshot = clone(candidate[index].assignments);
        for (const [first, second] of [['S1', 'S2'], ['S1', 'S3'], ['S2', 'S3'], ['X1', 'X2'], ['X1', 'X3'], ['X2', 'X3']]) {
          if (!swapAllowed(cfg, candidate, index, first, second)) continue;
          if (!validate(cfg, candidate).violations.some(item => item.rule !== '舒适代码期限次')) {
            rows = candidate;
            break;
          }
          candidate[index].assignments = snapshot;
        }
        if (rows) break;
      }
    }
    if (!rows) return null;
    const phases = Array.from({ length: periodCount }, (_, period) => {
      const bits = {};
      for (const person of cfg.people) {
        if (isFixed(cfg, person)) continue;
        const code = codeMap(cfg)[personCodeOnNight(rows[period * 8], person.id)];
        bits[person.id] = code && code.family !== 'J' ? 0 : 1;
      }
      return { period, bits, relaxLevel: 0 };
    });
    return { nights: rows, allNights: rows, phases, warnings: [], relaxed: false, phase: phases[phases.length - 1].bits };
  }

  const ROTATED_BALANCED_TEMPLATE = [
    {"S1":"P03","S2":"P05","S3":"P04","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J2":"P06","J1":"P10","J3":"P01","J4":"P02","J6":"P07","J7":"P09"},
    {"S1":"P01","S2":"P02","S3":"P06","X1":"P07","X2":"P09","X3":"P10","J5":"P13","J1":"P12","J2":"P05","J7":"P11","J4":"P04","J3":"P03","J6":"P08"},
    {"S1":"P03","S2":"P04","S3":"P05","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J4":"P06","J1":"P01","J2":"P02","J7":"P07","J6":"P09","J3":"P10"},
    {"S1":"P02","S2":"P01","S3":"P06","X1":"P09","X2":"P07","X3":"P10","J5":"P13","J7":"P12","J3":"P05","J4":"P11","J1":"P04","J6":"P03","J2":"P08"},
    {"S1":"P03","S2":"P05","S3":"P04","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J3":"P06","J4":"P10","J6":"P01","J7":"P02","J1":"P07","J2":"P09"},
    {"S1":"P02","S2":"P01","S3":"P06","X1":"P07","X2":"P09","X3":"P10","J5":"P13","J6":"P12","J4":"P05","J3":"P11","J7":"P04","J2":"P03","J1":"P08"},
    {"S1":"P03","S2":"P04","S3":"P05","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J7":"P06","J4":"P01","J6":"P02","J3":"P07","J1":"P09","J2":"P10"},
    {"S1":"P01","S2":"P02","S3":"P06","X1":"P09","X2":"P07","X3":"P10","J5":"P13","J1":"P12","J7":"P05","J2":"P11","J6":"P04","J4":"P03","J3":"P08"},
    {"S1":"P01","S2":"P06","S3":"P05","X1":"P09","X2":"P08","X3":"P12","J5":"P13","J4":"P11","J1":"P02","J7":"P03","J3":"P04","J6":"P10","J2":"P07"},
    {"S1":"P02","S2":"P03","S3":"P04","X1":"P07","X2":"P10","X3":"P11","J5":"P13","J1":"P12","J6":"P05","J2":"P06","J7":"P01","J4":"P08","J3":"P09"},
    {"S1":"P01","S2":"P06","S3":"P05","X1":"P09","X2":"P08","X3":"P12","J5":"P13","J2":"P11","J1":"P04","J7":"P10","J3":"P02","J6":"P03","J4":"P07"},
    {"S1":"P02","S2":"P03","S3":"P04","X1":"P07","X2":"P10","X3":"P11","J5":"P13","J7":"P12","J2":"P05","J6":"P06","J1":"P01","J3":"P08","J4":"P09"},
    {"S1":"P01","S2":"P06","S3":"P05","X1":"P08","X2":"P09","X3":"P12","J5":"P13","J7":"P11","J6":"P02","J1":"P03","J2":"P04","J4":"P10","J3":"P07"},
    {"S1":"P03","S2":"P02","S3":"P04","X1":"P07","X2":"P11","X3":"P10","J5":"P13","J6":"P12","J4":"P05","J3":"P06","J2":"P01","J7":"P08","J1":"P09"},
    {"S1":"P01","S2":"P05","S3":"P06","X1":"P08","X2":"P09","X3":"P12","J5":"P13","J3":"P11","J4":"P04","J1":"P10","J7":"P02","J2":"P03","J6":"P07"},
    {"S1":"P03","S2":"P02","S3":"P04","X1":"P07","X2":"P11","X3":"P10","J5":"P13","J7":"P12","J3":"P05","J4":"P06","J6":"P01","J1":"P08","J2":"P09"},
    {"S1":"P03","S2":"P01","S3":"P06","X1":"P07","X2":"P08","X3":"P10","J5":"P13","J6":"P12","J7":"P05","J4":"P04","J1":"P02","J2":"P11","J3":"P09"},
    {"S1":"P02","S2":"P04","S3":"P05","X1":"P09","X2":"P11","X3":"P12","J5":"P13","J7":"P06","J3":"P01","J1":"P03","J4":"P07","J6":"P08","J2":"P10"},
    {"S1":"P01","S2":"P03","S3":"P06","X1":"P08","X2":"P07","X3":"P10","J5":"P13","J1":"P12","J4":"P05","J3":"P11","J7":"P04","J2":"P02","J6":"P09"},
    {"S1":"P02","S2":"P04","S3":"P05","X1":"P09","X2":"P11","X3":"P12","J5":"P13","J2":"P06","J6":"P10","J4":"P01","J3":"P03","J1":"P07","J7":"P08"},
    {"S1":"P01","S2":"P03","S3":"P06","X1":"P07","X2":"P08","X3":"P10","J5":"P13","J1":"P12","J2":"P05","J7":"P11","J6":"P04","J3":"P02","J4":"P09"},
    {"S1":"P02","S2":"P05","S3":"P04","X1":"P09","X2":"P11","X3":"P12","J5":"P13","J4":"P06","J2":"P01","J6":"P03","J7":"P07","J1":"P08","J3":"P10"},
    {"S1":"P03","S2":"P01","S3":"P06","X1":"P08","X2":"P07","X3":"P10","J5":"P13","J7":"P12","J3":"P05","J4":"P11","J1":"P04","J6":"P02","J2":"P09"},
    {"S1":"P02","S2":"P04","S3":"P05","X1":"P09","X2":"P11","X3":"P12","J5":"P13","J3":"P06","J7":"P10","J1":"P01","J4":"P03","J6":"P07","J2":"P08"}
  ];

  const ROTATED_COMFORT_TEMPLATE = [
    {"S1":"P03","S2":"P05","S3":"P04","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J2":"P06","J6":"P10","J1":"P01","J4":"P02","J3":"P07","J7":"P09"},
    {"S1":"P02","S2":"P01","S3":"P06","X1":"P09","X2":"P07","X3":"P10","J5":"P13","J7":"P12","J3":"P11","J4":"P05","J6":"P04","J1":"P03","J2":"P08"},
    {"S1":"P03","S2":"P04","S3":"P05","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J3":"P06","J7":"P10","J2":"P01","J6":"P02","J1":"P07","J4":"P09"},
    {"S1":"P01","S2":"P02","S3":"P06","X1":"P07","X2":"P09","X3":"P10","J5":"P13","J1":"P12","J2":"P05","J4":"P04","J7":"P11","J6":"P03","J3":"P08"},
    {"S1":"P03","S2":"P05","S3":"P04","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J7":"P06","J1":"P02","J2":"P10","J6":"P01","J4":"P07","J3":"P09"},
    {"S1":"P02","S2":"P01","S3":"P06","X1":"P09","X2":"P07","X3":"P10","J5":"P13","J6":"P12","J3":"P03","J7":"P05","J1":"P04","J2":"P11","J4":"P08"},
    {"S1":"P03","S2":"P04","S3":"P05","X1":"P08","X2":"P11","X3":"P12","J5":"P13","J4":"P06","J3":"P10","J7":"P01","J2":"P02","J6":"P07","J1":"P09"},
    {"S1":"P01","S2":"P02","S3":"P06","X1":"P07","X2":"P09","X3":"P10","J1":"P12","J5":"P13","J3":"P05","J4":"P11","J7":"P04","J2":"P03","J6":"P08"},
    {"S1":"P01","S2":"P03","S3":"P04","X1":"P09","X2":"P10","X3":"P11","J1":"P12","J5":"P13","J2":"P06","J6":"P05","J4":"P07","J3":"P08","J7":"P02"},
    {"S1":"P02","S2":"P06","S3":"P05","X1":"P07","X2":"P08","X3":"P12","J5":"P13","J4":"P11","J3":"P01","J7":"P03","J2":"P04","J1":"P10","J6":"P09"},
    {"S1":"P01","S2":"P03","S3":"P04","X1":"P09","X2":"P10","X3":"P11","J1":"P12","J5":"P13","J2":"P05","J6":"P06","J3":"P02","J4":"P08","J7":"P07"},
    {"S1":"P02","S2":"P06","S3":"P05","X1":"P07","X2":"P08","X3":"P12","J5":"P13","J3":"P11","J1":"P04","J4":"P01","J2":"P03","J7":"P09","J6":"P10"},
    {"S1":"P03","S2":"P01","S3":"P04","X1":"P09","X2":"P11","X3":"P10","J1":"P02","J5":"P13","J4":"P05","J3":"P06","J2":"P07","J6":"P12","J7":"P08"},
    {"S1":"P02","S2":"P06","S3":"P05","X1":"P08","X2":"P07","X3":"P12","J5":"P13","J2":"P11","J4":"P04","J1":"P03","J3":"P09","J6":"P01","J7":"P10"},
    {"S1":"P03","S2":"P01","S3":"P04","X1":"P09","X2":"P11","X3":"P10","J5":"P13","J7":"P12","J3":"P05","J4":"P06","J2":"P02","J1":"P08","J6":"P07"},
    {"S1":"P02","S2":"P05","S3":"P06","X1":"P08","X2":"P07","X3":"P12","J5":"P13","J1":"P01","J3":"P04","J4":"P10","J2":"P09","J6":"P03","J7":"P11"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P09","X2":"P08","X3":"P12","J5":"P13","J4":"P02","J3":"P03","J1":"P07","J2":"P10","J7":"P06","J6":"P11"},
    {"S1":"P03","S2":"P02","S3":"P06","X1":"P07","X2":"P10","X3":"P11","J1":"P01","J5":"P13","J2":"P05","J6":"P04","J3":"P08","J4":"P09","J7":"P12"},
    {"S1":"P01","S2":"P05","S3":"P04","X1":"P08","X2":"P09","X3":"P12","J5":"P13","J3":"P07","J6":"P06","J1":"P03","J4":"P10","J2":"P11","J7":"P02"},
    {"S1":"P02","S2":"P03","S3":"P06","X1":"P07","X2":"P11","X3":"P10","J1":"P12","J5":"P13","J4":"P01","J3":"P05","J7":"P04","J2":"P09","J6":"P08"},
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P08","X2":"P09","X3":"P12","J5":"P13","J3":"P06","J4":"P11","J1":"P10","J2":"P07","J6":"P02","J7":"P03"},
    {"S1":"P02","S2":"P03","S3":"P06","X1":"P07","X2":"P10","X3":"P11","J1":"P12","J5":"P13","J2":"P01","J4":"P08","J3":"P04","J7":"P05","J6":"P09"},
    {"S1":"P01","S2":"P04","S3":"P05","X1":"P08","X2":"P09","X3":"P12","J5":"P13","J4":"P06","J3":"P11","J1":"P02","J2":"P03","J7":"P07","J6":"P10"},
    {"S1":"P03","S2":"P02","S3":"P06","X1":"P07","X2":"P10","X3":"P11","J5":"P13","J4":"P05","J6":"P12","J3":"P01","J1":"P09","J2":"P04","J7":"P08"}
  ];

  function rotatedTemplatePeriod(cfg, options) {
    if (!cfg.rules.strictAlternation || !cfg.rules.rotateCriticalTeacherPhases || options.nightsPerPeriod !== 8) return null;
    const template = cfg.rules.limitComfortableCodes ? ROTATED_COMFORT_TEMPLATE : ROTATED_BALANCED_TEMPLATE;
    const start = options.period % 3 * 8;
    const rows = template.slice(start, start + 8).map((assignments, nightInPeriod) => ({
      index: options.startIndex + nightInPeriod,
      period: options.period,
      nightInPeriod: nightInPeriod + 1,
      date: addDays(options.startDate, nightInPeriod),
      assignments: clone(assignments)
    }));
    if (validate(cfg, options.previous ? [options.previous, ...rows] : rows).violations.length) return null;
    for (const night of rows) for (const codeId of Object.keys(night.assignments)) options.counts[night.assignments[codeId]][codeId]++;
    const bits = {};
    for (const person of cfg.people) {
      if (isFixed(cfg, person)) continue;
      const code = codeMap(cfg)[personCodeOnNight(rows[0], person.id)];
      bits[person.id] = code && code.family !== 'J' ? 0 : 1;
    }
    return { rows, bits };
  }

  function templatePeriod(cfg, options) {
    if (options.nightsPerPeriod !== DEFAULT_PERIOD_TEMPLATE.length || (options.previous && cfg.rules.rotateCriticalTeacherPhases) || (!cfg.rules.strictAlternation && !cfg.rules.equalTeacherBigNights)) return null;
    const rows = (cfg.rules.limitComfortableCodes ? ROTATED_COMFORT_TEMPLATE.slice(0, DEFAULT_PERIOD_TEMPLATE.length) : DEFAULT_PERIOD_TEMPLATE).map((assignments, nightInPeriod) => ({
      index: options.startIndex + nightInPeriod,
      period: options.period,
      nightInPeriod: nightInPeriod + 1,
      date: addDays(options.startDate, nightInPeriod),
      assignments: clone(assignments)
    }));
    const report = validate(cfg, options.previous ? [options.previous, ...rows] : rows);
    if (report.violations.some(item => item.rule !== '舒适代码期限次')) return null;
    for (const night of rows) for (const codeId of Object.keys(night.assignments)) options.counts[night.assignments[codeId]][codeId]++;
    const bits = {};
    const codes = codeMap(cfg);
    for (const person of cfg.people) {
      if (isFixed(cfg, person)) continue;
      const code = codes[personCodeOnNight(rows[0], person.id)];
      bits[person.id] = code && code.family !== 'J' ? 0 : 1;
    }
    return { rows, bits };
  }

  function balanceComfortableCodes(cfg, nights, editableStart = 0) {
    if (!cfg.rules.limitComfortableCodes) return;
    for (const targetCode of ['J6', 'J7']) {
      const eligible = cfg.people.filter(person => person.codes.includes(targetCode) && !isFixed(cfg, person));
      const counts = () => eligible.map(person => nights.filter(night => night.assignments[targetCode] === person.id).length);
      const targetViolations = () => validate(cfg, nights).violations.filter(item => item.rule === '舒适代码期限次' && item.message.includes(targetCode));
      const otherViolations = () => validate(cfg, nights).violations.filter(item => !(item.rule === '舒适代码期限次' && item.message.includes(targetCode)) && item.rule !== '期内 J 码不重样');
      const initial = nights.map(night => clone(night.assignments));
      const seen = new Set();
      let nodes = 0;

      function search(depth) {
        const currentValues = counts();
        const currentCost = pairCost(currentValues);
        if (currentCost === 0 && validate(cfg, nights).violations.length === 0) return true;
        const signature = nights.map(night => night.assignments[targetCode]).join(',');
        if (seen.has(signature) || depth >= 20 || ++nodes > 2000) return false;
        seen.add(signature);
        const actions = [];
        for (let index = editableStart; index < nights.length; index++) {
          const holder = nights[index].assignments[targetCode];
          for (const person of eligible) {
            const otherCode = Object.keys(nights[index].assignments).find(code => nights[index].assignments[code] === person.id && code[0] === 'J' && code !== targetCode && code !== (targetCode === 'J6' ? 'J7' : 'J6'));
            if (!otherCode || person.id === holder) continue;
            const snapshot = clone(nights[index].assignments);
            nights[index].assignments[targetCode] = person.id;
            nights[index].assignments[otherCode] = holder;
            if (!otherViolations().length) {
              const after = counts();
              const cost = pairCost(after);
              if (cost <= currentCost) actions.push({ index, otherCode, holder, person: person.id, cost });
            }
            nights[index].assignments = snapshot;
          }
        }
        actions.sort((a, b) => a.cost - b.cost);
        for (const action of actions) {
          nights[action.index].assignments[targetCode] = action.person;
          nights[action.index].assignments[action.otherCode] = action.holder;
          if (search(depth + 1)) return true;
          nights[action.index].assignments[targetCode] = action.holder;
          nights[action.index].assignments[action.otherCode] = action.person;
        }
        return false;
      }

      if (!search(0)) for (let index = 0; index < nights.length; index++) nights[index].assignments = initial[index];
    }
  }

  function balanceS1WithinPeriod(cfg, nights) {
    if (!cfg.rules.balanceS1WithinPeriod || !cfg.rules.strictAlternation || !cfg.rules.rotateCriticalTeacherPhases) return;
    const people = personMap(cfg);
    const periods = new Map();
    for (const night of nights) {
      if (!periods.has(night.period)) periods.set(night.period, []);
      periods.get(night.period).push(night);
    }
    const concentrated = new Map();
    for (const [period, rows] of periods) {
      const counts = teacherGroup(cfg, 'S').map(person => ({ id: person.id, count: rows.filter(night => night.assignments.S1 === person.id).length }));
      counts.sort((a, b) => b.count - a.count);
      if (counts[0].count !== 4) return;
      concentrated.set(period, counts[0].id);
    }
    const order = [...new Set(concentrated.values())];
    for (const [period, rows] of periods) {
      const from = concentrated.get(period);
      const orderIndex = order.indexOf(from);
      const to = order.length === 3 ? order[(orderIndex + 1) % 3] : order.find(id => id !== from);
      if (!to) return;
      const usedByFrom = new Set(rows.map(night => personCodeOnNight(night, from)).filter(code => code && code[0] === 'J'));
      const candidates = rows.slice().sort((a, b) => Math.min(a.nightInPeriod - 1, rows.length - a.nightInPeriod) - Math.min(b.nightInPeriod - 1, rows.length - b.nightInPeriod));
      let accepted = false;
      for (const night of candidates) {
        if (night.assignments.S1 !== from) continue;
        const jCode = personCodeOnNight(night, to);
        if (!jCode || jCode[0] !== 'J' || usedByFrom.has(jCode) || !people[from].codes.includes(jCode)) continue;
        const snapshot = clone(night.assignments);
        night.assignments.S1 = to;
        night.assignments[jCode] = from;
        night.balancedS1Swap = { from, to, jCode };
        const report = validate(cfg, nights);
        const remaining = report.violations.filter(item => !(
          (item.person === to && ['本族与 J 严格交替', '同一大类代码不连值', '大夜不连续'].includes(item.rule)) ||
          (item.person === from && item.rule === '本族与 J 严格交替')
        ));
        if (!remaining.length) {
          accepted = true;
          break;
        }
        night.assignments = snapshot;
        delete night.balancedS1Swap;
      }
      if (!accepted) throw new Error(`第 ${period + 1} 期无法在保证其余硬约束的前提下完成 S1 3:3:2 调班`);
    }
  }

  function balanceSmallCodes(cfg, nights, editableStart = 0) {
    for (const side of ['S', 'X']) {
      const small = side === 'S' ? 'S3' : 'X3';
      const secondBig = side === 'S' ? 'S2' : 'X2';
      const eligible = sidePeople(cfg, side).filter(person => person.codes.includes(small) && person.name !== '梁恩凡');
      const values = () => eligible.map(person => nights.filter(night => night.assignments[small] === person.id).length);
      for (let pass = 0; pass < 60; pass++) {
        const currentCost = pairCost(values());
        let best = null;
        for (let index = editableStart; index < nights.length; index++) {
          const snapshot = clone(nights[index].assignments);
          if (swapAllowed(cfg, nights, index, small, secondBig)) {
            const cost = pairCost(values());
            if (cost < currentCost && (!best || cost < best.cost)) best = { index, snapshot, cost };
            nights[index].assignments = snapshot;
          }
          for (const person of eligible) {
            const jCode = Object.keys(nights[index].assignments).find(code => nights[index].assignments[code] === person.id && ['J1', 'J2', 'J3', 'J4', 'J6', 'J7'].includes(code));
            if (!jCode) continue;
            const jSnapshot = clone(nights[index].assignments);
            if (!swapAllowed(cfg, nights, index, small, jCode) || validate(cfg, nights).violations.length) {
              nights[index].assignments = jSnapshot;
              continue;
            }
            const cost = pairCost(values());
            if (cost < currentCost && (!best || cost < best.cost)) best = { index, snapshot: jSnapshot, cost };
            nights[index].assignments = jSnapshot;
          }
        }
        if (!best) break;
        nights[best.index].assignments = best.snapshot;
      }
      if (side === 'X' && cfg.rules.allowYeQingConsecutiveX3) {
        const ye = cfg.people.find(person => person.name === '叶青');
        for (let pass = 0; pass < 12; pass++) {
          let moved = false;
          for (let index = editableStart; index < nights.length && !moved; index++) {
            if (nights[index].assignments.X3 !== ye.id) continue;
            for (const jCode of ['J1', 'J6', 'J7']) {
              const snapshot = clone(nights[index].assignments);
              const other = nights[index].assignments[jCode];
              if (!other || other === ye.id) continue;
              nights[index].assignments.X3 = other;
              nights[index].assignments[jCode] = ye.id;
              if (!validate(cfg, nights).violations.length) {
                moved = true;
                break;
              }
              nights[index].assignments = snapshot;
            }
          }
          if (!moved) break;
        }
      }
      const seen = new Set();
      let bestCost = pairCost(values());
      let bestAssignments = nights.map(night => clone(night.assignments));
      function search(depth) {
        const current = values();
        const cost = pairCost(current);
        if (cost < bestCost) {
          bestCost = cost;
          bestAssignments = nights.map(night => clone(night.assignments));
        }
        if (cost === 0) return true;
        if (depth >= 24) return false;
        const signature = current.join(',');
        if (seen.has(signature)) return false;
        seen.add(signature);
        const actions = [];
        for (let index = editableStart; index < nights.length; index++) {
          const snapshot = clone(nights[index].assignments);
          if (swapAllowed(cfg, nights, index, small, secondBig)) {
            const after = values();
            actions.push({ index, snapshot, cost: pairCost(after) });
            nights[index].assignments = snapshot;
          }
          for (const person of eligible) {
            const jCode = Object.keys(nights[index].assignments).find(code => nights[index].assignments[code] === person.id && ['J1', 'J2', 'J3', 'J4'].includes(code));
            if (!jCode) continue;
            const jSnapshot = clone(nights[index].assignments);
            if (!swapAllowed(cfg, nights, index, small, jCode) || validate(cfg, nights).violations.length) {
              nights[index].assignments = jSnapshot;
              continue;
            }
            const after = values();
            actions.push({ index, snapshot: jSnapshot, cost: pairCost(after) });
            nights[index].assignments = jSnapshot;
          }
        }
        actions.sort((a, b) => a.cost - b.cost);
        for (const action of actions) {
          if (!swapAllowed(cfg, nights, action.index, small, secondBig)) continue;
          if (search(depth + 1)) return true;
          nights[action.index].assignments = action.snapshot;
        }
        return false;
      }
      search(0);
      if (pairCost(values()) !== 0) for (let index = 0; index < nights.length; index++) nights[index].assignments = bestAssignments[index];
    }
  }

  function* solveGenerator(cfg, options = {}) {
    const errors = preflight(cfg);
    if (errors.length) {
      const error = new Error(`结构预检失败：\n${errors.map(item => `• ${item}`).join('\n')}`);
      error.details = errors;
      throw error;
    }
    const history = normalizeHistory(cfg, options.history || []);
    const periods = Number(options.periods || cfg.params.periods);
    const nightsPerPeriod = Number(options.nightsPerPeriod || cfg.params.nightsPerPeriod);
    const budget = Number(options.timeBudget || cfg.params.timeBudget);
    const globalDeadline = Date.now() + Math.max(50, budget);
    const rng = makeRng(options.seed == null ? cfg.params.seed : options.seed);
    const counts = emptyCounts(cfg, history);
    const comfortTargets = {};
    if (cfg.rules.limitComfortableCodes) {
      const finalNights = history.length + periods * nightsPerPeriod;
      for (const codeId of ['J6', 'J7']) {
        const eligible = cfg.people.filter(person => person.codes.includes(codeId) && !isFixed(cfg, person));
        const targets = Object.fromEntries(eligible.map(person => [person.id, counts[person.id][codeId]]));
        for (let index = history.length; index < finalNights; index++) {
          eligible.sort((a, b) => targets[a.id] - targets[b.id] || a.id.localeCompare(b.id));
          targets[eligible[0].id]++;
        }
        comfortTargets[codeId] = targets;
      }
    }
    const allNights = history.slice();
    const generated = [];
    const generatedPhases = [];
    const warnings = [];
    let relaxed = false;
    let phase = options.phase || (history.length && cfg.rules.strictAlternation ? inferNextPhase(cfg, history) : null);
    let startDate = options.startDate || (history.length ? addDays(history[history.length - 1].date, 1) : cfg.params.startDate);
    let period = history.length ? history[history.length - 1].period + 1 : 0;
    if (!history.length && !cfg.rules.strictAlternation && !cfg.rules.equalTeacherBigNights) {
      const constructed = balancedSchedule(cfg, startDate, periods);
      if (constructed) return constructed;
    }

    for (let periodOffset = 0; periodOffset < periods; periodOffset++) {
      if (cfg.rules.strictAlternation && cfg.rules.rotateCriticalTeacherPhases && allNights.length) phase = null;
      if (!cfg.rules.strictAlternation) phase = cfg.rules.equalTeacherBigNights && generatedPhases.length ? generatedPhases[generatedPhases.length - 1].bits : null;
      let periodRows = null;
      let selectedPhase = null;
      let usedRelaxLevel = 0;
      const constructed = rotatedTemplatePeriod(cfg, {
        counts, previous: allNights[allNights.length - 1], period, nightsPerPeriod,
        startIndex: allNights.length, startDate, comfortTargets
      });
      if (constructed) {
        periodRows = constructed.rows;
        selectedPhase = constructed.bits;
      }
      let phases = periodRows ? [] : phase ? [{ bits: clone(phase), score: 0 }] : rankPhases(cfg, { counts, nightsPerPeriod, previous: allNights[allNights.length - 1], rng });
      if (!phase && allNights.length && !(cfg.rules.strictAlternation && cfg.rules.rotateCriticalTeacherPhases)) phases = phases.filter(candidate => boundaryPhasePossible(cfg, candidate.bits, allNights[allNights.length - 1], counts, rng));
      if (!phase && phases.length > 36) phases = phases.slice(0, 36);
      for (let relaxLevel = 0; relaxLevel <= 2 && !periodRows; relaxLevel++) {
        for (let phaseIndex = 0; phaseIndex < phases.length && !periodRows; phaseIndex++) {
          if (Date.now() >= globalDeadline) break;
          const candidatePhase = phases[phaseIndex].bits;
          yield { type: 'phase', period, phase: phaseIndex + 1, phaseCount: phases.length, relaxLevel };
          const remainingPhases = Math.max(1, Math.min(4, phases.length - phaseIndex));
          const phaseDeadline = Math.min(globalDeadline, Date.now() + Math.max(80, Math.min(phases.length === 1 ? globalDeadline - Date.now() : 1000, (globalDeadline - Date.now()) / remainingPhases)));
          for (let retry = 0; retry < 3 && !periodRows && Date.now() < phaseDeadline; retry++) {
            const countsBefore = clone(counts);
            try {
              periodRows = yield* buildPeriod(cfg, {
                counts, phase: candidatePhase, previous: allNights[allNights.length - 1], period,
                nightsPerPeriod, rng, deadline: phaseDeadline, relaxLevel,
                startIndex: allNights.length, startDate, allowBacktrack: retry === 2,
                previousPeriod: allNights.length >= nightsPerPeriod ? allNights.slice(-nightsPerPeriod) : null,
                allowPhaseRotation: cfg.rules.strictAlternation && cfg.rules.rotateCriticalTeacherPhases && allNights.length > 0,
                comfortTargets
              });
            } catch (error) {
              if (!error.timeout) throw error;
            }
            if (!periodRows) {
              for (const personId of Object.keys(countsBefore)) {
                for (const codeId of Object.keys(countsBefore[personId])) counts[personId][codeId] = countsBefore[personId][codeId];
              }
            }
            if (periodRows && relaxLevel > 0 && Object.values(validate(cfg, periodRows).violations).length) {
              periodRows = null;
              break;
            }
          }
          if (periodRows) {
            selectedPhase = candidatePhase;
            usedRelaxLevel = relaxLevel;
          }
          if (relaxLevel > 0 && Date.now() >= globalDeadline) break;
        }
        if (relaxLevel > 0 && !periodRows) phases = phases.slice(0, 3);
      }
      if (!periodRows) {
        const fallback = templatePeriod(cfg, {
          counts, previous: allNights[allNights.length - 1], period, nightsPerPeriod,
          startIndex: allNights.length, startDate
        });
        if (fallback) {
          periodRows = fallback.rows;
          selectedPhase = fallback.bits;
          usedRelaxLevel = 0;
        }
      }
      if (!periodRows && !history.length && !cfg.rules.strictAlternation && !cfg.rules.equalTeacherBigNights) {
        const fallback = balancedSchedule(cfg, options.startDate || cfg.params.startDate, periods);
        if (fallback) return fallback;
      }
      if (!periodRows) throw new Error(`第 ${period + 1} 期在 ${budget}ms 预算内未找到完整班表，请增加求解预算或调整人员、搭档与规则；未返回半成品班表`);
      if (usedRelaxLevel > 0) {
        relaxed = true;
        warnings.push(usedRelaxLevel === 1 ? `第 ${period + 1} 期严格建表失败，仅对一名最受限人员放宽期内 J 码去重` : `第 ${period + 1} 期严格建表失败，已完全放宽期内 J 码去重`);
      }
      balanceTeacherBig(cfg, generated.concat(periodRows));
      balanceCriticalCodes(cfg, periodRows);
      const check = validate(cfg, allNights.concat(periodRows));
      if (check.violations.some(item => item.rule !== '舒适代码期限次')) {
        throw new Error(`内部复核未通过：${check.violations.slice(0, 3).map(item => item.message).join('；')}`);
      }
      for (const night of periodRows) {
        allNights.push(night);
        generated.push(night);
      }
      generatedPhases.push({ period, bits: clone(selectedPhase), relaxLevel: usedRelaxLevel });
      phase = cfg.rules.strictAlternation ? selectedPhase : null;
      period++;
      startDate = addDays(startDate, nightsPerPeriod);
      yield { type: 'period-complete', period: period - 1, generated: generated.length };
    }
    balanceCriticalCodes(cfg, history.length ? generated : allNights);
    if (!cfg.rules.strictAlternation && !cfg.rules.equalTeacherBigNights) {
      balanceSmallCodes(cfg, allNights, history.length);
      balanceSmallCodes(cfg, allNights, history.length);
    }
    balanceS1WithinPeriod(cfg, generated);
    const finalCheck = validate(cfg, allNights);
    if (finalCheck.violations.length) throw new Error(`最终定向均摊后复核未通过：${finalCheck.violations.slice(0, 3).map(item => item.message).join('；')}`);
    return { nights: generated, allNights, phases: generatedPhases, warnings, relaxed, phase };
  }

  function solve(cfg, options = {}) {
    const iterator = solveGenerator(cfg, options);
    let step = iterator.next();
    while (!step.done) step = iterator.next();
    return step.value;
  }

  function solveAsync(cfg, options = {}, onProgress) {
    return new Promise((resolve, reject) => {
      const iterator = solveGenerator(cfg, options);
      function advance() {
        try {
          const started = Date.now();
          let step;
          do {
            step = iterator.next();
            if (step.done) {
              resolve(step.value);
              return;
            }
            if (onProgress) onProgress(step.value);
          } while (Date.now() - started < 12);
          setTimeout(advance, 0);
        } catch (error) {
          reject(error);
        }
      }
      setTimeout(advance, 0);
    });
  }

  const NightWatchSolver = {
    preflight,
    enumeratePhases,
    rankPhases,
    inferNextPhase,
    analyze,
    validate,
    solve,
    solveGenerator,
    solveAsync,
    balanceTeacherBig,
    balanceCriticalCodes,
    addDays
  };

  return { NightWatchSolver };
});
