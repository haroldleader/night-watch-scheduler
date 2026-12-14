(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NightWatchData = api.NightWatchData;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const codeRows = [
    ['S1', 'S', '上半夜大夜', true, false],
    ['S2', 'S', '上半夜大夜', true, false],
    ['S3', 'S', '上半夜小夜', false, true],
    ['X1', 'X', '下半夜大夜', true, false],
    ['X2', 'X', '下半夜大夜', true, false],
    ['X3', 'X', '下半夜小夜', false, true],
    ['J1', 'J', '通用岗位 1', false, false],
    ['J2', 'J', '通用岗位 2', false, false],
    ['J3', 'J', '通用岗位 3', false, false],
    ['J4', 'J', '通用岗位 4', false, false],
    ['J5', 'J', '通用岗位 5', false, false],
    ['J6', 'J', '通用岗位 6', false, false],
    ['J7', 'J', '通用岗位 7', false, false]
  ];

  const personRows = [
    ['荆飞', '教员', 'S1 S2 S3 J1 J2 J3 J4 J6 J7', ''],
    ['凌世豪', '教员', 'S1 S2 S3 J1 J2 J3 J4 J6 J7', ''],
    ['李燏', '教员', 'S1 S2 S3 J1 J2 J3 J4 J6 J7', ''],
    ['彭澎', '放单三年以上', 'S2 S3 J1 J2 J3 J4 J6 J7', ''],
    ['张嘉健', '放单不足三年', 'S2 S3 J2 J3 J4 J6 J7', ''],
    ['冯振东', '放单不足三年', 'S2 S3 J2 J3 J4 J6 J7', ''],
    ['王刚', '教员', 'X1 X2 X3 J1 J2 J3 J4 J5 J6 J7', ''],
    ['黑妍茹', '教员', 'X1 X2 X3 J1 J2 J3 J4 J5 J6 J7', ''],
    ['陈诗薇', '教员', 'X1 X2 X3 J1 J2 J3 J4 J5 J6 J7', ''],
    ['曹超宁', '放单三年以上', 'X2 X3 J1 J2 J3 J4 J5 J6 J7', ''],
    ['赵宇', '放单不足三年', 'X2 X3 J2 J3 J4 J5 J6 J7', ''],
    ['叶青', '放单三年以上', 'J1 J6 J7 X3', ''],
    ['梁恩凡', '半放单', 'J5', 'J5']
  ];

  const qualificationShort = {
    '教员': '教',
    '放单三年以上': '三',
    '放单不足三年': '少',
    '半放单': '半'
  };

  function createConfig() {
    const codes = codeRows.map(row => ({
      id: row[0], family: row[1], meaning: row[2], big: row[3], small: row[4],
      group: row[0] === 'S1' || row[0] === 'S2' ? 'S-big' :
        row[0] === 'X1' || row[0] === 'X2' ? 'X-big' : row[0]
    }));
    const people = personRows.map((row, index) => ({
      id: 'P' + String(index + 1).padStart(2, '0'),
      name: row[0], qualification: row[1], shortQualification: qualificationShort[row[1]],
      codes: row[2].split(' '), fixedCode: row[3]
    }));
    const partnerRows = [
      ['S1', 'S2', false], ['S3', 'J6', false], ['X1', 'X2', false],
      ['X3', 'J3', false], ['J2', 'J4', false], ['J1', 'J5', false],
      ['J5', 'J1', false], ['X2', 'J6', false], ['J2', 'J3', true]
    ];
    const partners = partnerRows.map((row, index) => ({
      id: 'G' + String(index + 1).padStart(2, '0'), a: row[0], b: row[1], exactlyOneTeacher: row[2]
    }));
    return {
      version: 1,
      codes,
      people,
      partners,
      rules: {
        enforceQualifications: true,
        requireTeacherForCritical: true,
        enforceFixedCodes: true,
        strictAlternation: false,
        noConsecutiveSameCode: true,
        noConsecutiveBig: true,
        noConsecutiveSmall: true,
        uniquePeriodJ: true,
        forbidYoungYoung: true,
        forbidYoungSemi: true,
        forbidSemiSemi: true,
        enforceExactlyOneTeacher: true,
        allowYeQingConsecutiveX3: true,
        equalTeacherBigNights: false,
        rotateCriticalTeacherPhases: true,
        limitComfortableCodes: true,
        balanceS1WithinPeriod: false
      },
      params: {
        periods: 3,
        nightsPerPeriod: 8,
        startDate: '2026-01-05',
        timeBudget: 6000,
        seed: 1
      }
    };
  }

  return { NightWatchData: { createConfig, qualificationShort } };
});
