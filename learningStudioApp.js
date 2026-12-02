(function (root) {
  'use strict';
  let coach, diagnostic, listening, assistant, home;
  const progress = () => progressPayload();
  function commit(action) {
    const next = root.LearningStudioProgress.apply(state.learningStudio, action, STUDIO_CATALOG);
    const candidate = freshProgressCopy();
    candidate.learningStudio = next;
    if (!persistReplacement(candidate)) return false;
    coach?.refresh();
    home?.refresh();
    return true;
  }
  function navigate(action) {
    if (action.type === 'expression-review') {
      const due = ReviewEngine.dueItems(learningExpressions(), state.reviewSchedule);
      if (due.length) startRecall(due[0].id);
      else { setView('quiz'); setPracticeMode('recall'); }
    }
    else if (action.type === 'pathway') root.openPathwayLesson?.(action.levelId, action.lessonId);
    else if (action.type === 'foundation') root.openFoundationLesson?.(action.courseId, action.lessonId);
    else if (action.type === 'listening') { setView('listening'); if (action.lessonId) listening?.openLesson(action.lessonId, action.segmentId); }
    else if (action.type === 'diagnostic') setView('diagnostic');
    else if (action.type === 'report') setView('report');
    else if (action.type === 'workshop') setView('workshop');
  }
  root.refreshLearningStudio = () => { coach?.refresh(); diagnostic?.refresh(); listening?.refresh(); assistant?.refresh(); home?.refresh(); root.SkillWorkshop?.refresh(); };
  root.resetLearningStudioSession = () => { coach?.resetSession(); diagnostic?.resetSession(); listening?.resetSession(); root.SkillWorkshop?.resetSession(); };
  root.dailyEnglishStudioReady = (root.dailyEnglishAppReady || Promise.resolve()).then(() => {
    if (document.getElementById('dailyHome') && root.DailyHome) {
      home = root.DailyHome.mount({
        scenes: root.PICTURE_LESSONS, expressions: EXPRESSIONS, listening: STUDIO_CATALOG.listening, pathway: PATHWAY_CATALOG,
        state, navigate, setView, speak, toggleFavorite: toggleExpressionFavorite,
        setMinutes: (minutes) => coach.setMinutes(minutes),
        refreshPlan: () => coach?.refresh()
      });
    }
    coach = root.LearningCoach.mount({
      today: document.getElementById('learningCoachToday'), report: document.getElementById('learningCoachReport'),
      getProgress: progress, getCatalogs: () => ({ pathway: PATHWAY_CATALOG, foundation: FOUNDATION_CATALOG, expressions: learningExpressions() }),
      commit, navigate, onPlan: home?.renderPlan
    });
    diagnostic = root.LearningDiagnostic.mount(document.getElementById('view-diagnostic'), {
      getProgress: () => state.learningStudio, commit,
      onStart: (levelId) => {
        const level = PATHWAY_CATALOG.find((item) => item.id === levelId);
        if (level?.lessons[0]) root.openPathwayLesson(levelId, level.lessons[0].id);
      }
    });
    // A returning browser can have the previous HTML or a previous audio script in its cache.
    const practiceTarget = document.getElementById('listeningPractice') || document.getElementById('view-listening');
    listening = root.ListeningLab.mount(practiceTarget, { catalog: PATHWAY_CATALOG, getProgress: () => state.learningStudio, commit });
    const assistantPanel = document.getElementById('intensiveAssistant');
    if (assistantPanel) {
      assistantPanel.hidden = !(root.IntensiveListening && root.ListeningCaptions && root.EnglishSpeech?.playRecordings);
      if (!assistantPanel.hidden) assistant = root.IntensiveListening.mount(assistantPanel, {
        clips: root.HUMAN_AUDIO, level: state.learningStudio.preferences.levelId,
        findExpression: (phrase, id) => state.customExpressions.find(item => item.id === id) || CustomExpressions.findDuplicate(state.customExpressions, phrase),
        edit: openExpressionEditor, review: startRecall
      });
    }
    root.SkillWorkshop.mount(document.getElementById('view-workshop'), {
      catalog: SKILL_CATALOG, pathway: PATHWAY_CATALOG, level: () => state.learningStudio.preferences.levelId,
      progress: () => state.skillWorkshop,
      commit: (kind, record) => {
        const candidate = freshProgressCopy();
        candidate.skillWorkshop = SkillProgress.append(state.skillWorkshop, kind, record, SKILL_CATALOG);
        if (!persistReplacement(candidate)) return false;
        coach?.refresh(); return true;
      }
    });
    root.addEventListener('daily-english-view', (event) => { coach?.refresh(); if (event.detail?.view === 'today') home?.refresh(); });
    root.addEventListener('beforeunload', (event) => {
      if (root.LearningDiagnostic.hasPendingWork() || root.ListeningLab.hasPendingWork() || root.LearningCoach.hasPendingWork?.()) { event.preventDefault(); event.returnValue = ''; }
    });
    return true;
  }).catch(() => {
    const notice = document.getElementById('storageNotice');
    notice.textContent = '今日计划或专项练习未能加载，请刷新后重试。已有课程与记录仍然保留。'; notice.hidden = false;
    return false;
  });
})(window);
