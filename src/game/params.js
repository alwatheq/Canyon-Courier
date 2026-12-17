// Every tunable input the game can expose, with its physical units, an Arabic name and a TeX symbol.
// Missions reveal a subset; the Lab reveals all of them.

export const PARAMS = {
  Kp: { path: 'ctrl.Kp', name: 'الكسب التناسبي', sym: 'Kp', unit: 'N/m', tex: 'K_p', min: 0, max: 30, step: 0.5, fine: 0.05, term: 'P', group: 'المتحكم', help: 'الكسب التناسبي: كم نيوتن من الدفع يضيفه المتحكم لكل متر من الخطأ.' },
  Ki: { path: 'ctrl.Ki', name: 'الكسب التكاملي', sym: 'Ki', unit: 'N/(m·s)', tex: 'K_i', min: 0, max: 20, step: 0.25, fine: 0.05, term: 'I', group: 'المتحكم', help: 'الكسب التكاملي: سرعة نموّ الدفع المخزون لكل متر من الخطأ في كل ثانية.' },
  Kd: { path: 'ctrl.Kd', name: 'الكسب التفاضلي', sym: 'Kd', unit: 'N·s/m', tex: 'K_d', min: 0, max: 10, step: 0.25, fine: 0.05, term: 'D', group: 'المتحكم', help: 'الكسب التفاضلي: نيوتنات الكبح لكل متر في الثانية من السرعة المقيسة.' },
  Tf: { path: 'ctrl.Tf', name: 'مرشّح التفاضل', sym: 'Tf', unit: 's', tex: 'T_f', min: 0, max: 0.5, step: 0.01, fine: 0.002, group: 'المتحكم', help: 'الثابت الزمني لمرشّح التفاضل: كلما طال نعُمت الإشارة وتأخرت.' },
  h: { path: 'ctrl.h', name: 'دور العيّنة', sym: 'h', unit: 's', tex: 'h', min: 0.002, max: 0.25, step: 0.005, fine: 0.001, group: 'المتحكم', help: 'الزمن بين تحديثين للمتحكم، وتبقى الإشارة ثابتة بينهما.' },
  Kaw: { path: 'ctrl.Kaw', name: 'كسب الحساب الراجع', sym: 'Kaw', unit: '1/s', tex: 'K_{aw}', min: 0, max: 50, step: 1, fine: 0.25, group: 'المتحكم', help: 'سرعة تفريغ التكامل بالحساب الراجع ما دام المشغّل مشبعًا.' },
  bw: { path: 'ctrl.bw', name: 'وزن المرجع', sym: 'b', unit: '', tex: 'b', min: 0, max: 1, step: 0.05, fine: 0.01, group: 'المتحكم', help: 'الجزء من المرجع الذي يراه الحد التناسبي: 1 خطأ صريح، وما دونه يليّن قفزات المرجع وحدها.' },
  ramp: { path: 'ctrl.ramp', name: 'منحدر الهدف', sym: 'ṙmax', unit: 'm/s', tex: '\\dot r_{\\max}', min: 0, max: 5, step: 0.1, fine: 0.02, group: 'المتحكم', help: 'أقصى سرعة للهدف المُشكَّل، و0 قفزة.' },
  ff: { path: 'ctrl.ff', name: 'تغذية أمامية للحمولة', sym: 'uff', unit: 'N', tex: 'u_{ff}', min: -5, max: 10, step: 0.1, fine: 0.02, group: 'المتحكم', help: 'دفع يُضاف لحمل معلوم فوق دفع التحويم.' },
  KpO: { path: 'ctrl.KpO', name: 'التناسبي الخارجي (ارتفاع ← سرعة)', sym: 'Kpo', unit: '1/s', tex: 'K_{po}', min: 0, max: 10, step: 0.1, fine: 0.02, group: 'التتالي', help: 'الحلقة الخارجية: سرعة الصعود المطلوبة لكل متر من الفجوة.' },
  vMax: { path: 'ctrl.vMax', name: 'حد السرعة', sym: 'vmax', unit: 'm/s', tex: 'v_{\\max}', min: 0.2, max: 6, step: 0.1, fine: 0.02, group: 'التتالي', help: 'أكبر سرعة صعود أو هبوط تطلبها الحلقة الخارجية.' },
  KpV: { path: 'ctrl.KpV', name: 'التناسبي الداخلي (السرعة)', sym: 'Kpv', unit: 'N·s/m', tex: 'K_{pv}', min: 0, max: 20, step: 0.25, fine: 0.05, group: 'التتالي', help: 'الحلقة الداخلية: نيوتنات لكل متر في الثانية من خطأ السرعة.' },
  KiV: { path: 'ctrl.KiV', name: 'التكاملي الداخلي (السرعة)', sym: 'Kiv', unit: 'N/m', tex: 'K_{iv}', min: 0, max: 30, step: 0.25, fine: 0.05, group: 'التتالي', help: 'تكامل الحلقة الداخلية: يحمل الأحمال الثابتة.' },
  m: { path: 'params.m', name: 'كتلة الطائرة', sym: 'm', unit: 'kg', tex: 'm', min: 0.3, max: 4, step: 0.05, fine: 0.01, group: 'المنظومة', help: 'الكتلة فارغةً، ودفع التحويم مضبوط عليها.' },
  payload: { path: 'params.payload', name: 'الحمولة', sym: 'mp', unit: 'kg', tex: 'm_p', min: 0, max: 1.5, step: 0.05, fine: 0.01, group: 'المنظومة', help: 'كتلة إضافية لا يعرفها دفع التحويم: تزيد الوزن والقصور.' },
  b: { path: 'params.b', name: 'مقاومة الهواء', sym: 'b', unit: 'N·s/m', tex: 'b', min: 0, max: 5, step: 0.1, fine: 0.02, group: 'المنظومة', help: 'احتكاك هوائي يتناسب مع السرعة.' },
  tau: { path: 'params.tau', name: 'تأخر المحرك', sym: 'τ', unit: 's', tex: '\\tau', min: 0, max: 0.5, step: 0.01, fine: 0.002, group: 'المنظومة', help: 'الثابت الزمني للمحرك: يتبع الدفعُ الأمرَ بهذا التأخر.' },
  uMax: { path: 'params.uMax', name: 'حد الدفع', sym: 'umax', unit: 'N', tex: 'u_{\\max}', min: 5, max: 40, step: 0.5, fine: 0.1, group: 'المنظومة', help: 'أقصى دفع تقدر عليه المحركات.' },
  noise: { path: 'sensor.noise', name: 'ضجيج الحساس', sym: 'σ', unit: 'm', tex: '\\sigma', min: 0, max: 0.1, step: 0.002, fine: 0.0005, group: 'الحساس', help: 'الانحراف المعياري لضجيج أبيض على مقياس الارتفاع.' },
  bias: { path: 'sensor.bias', name: 'انحياز الحساس', sym: 'β', unit: 'm', tex: '\\beta', min: -0.5, max: 0.5, step: 0.01, fine: 0.002, group: 'الحساس', help: 'إزاحة ثابتة: يقرأ المقياس أعلى من الحقيقة بهذا القدر.' },
  res: { path: 'sensor.res', name: 'دقة الحساس', sym: 'q', unit: 'm', tex: 'q', min: 0, max: 0.2, step: 0.005, fine: 0.001, group: 'الحساس', help: 'خطوة التكميم في قراءة الارتفاع.' },
  sdelay: { path: 'sensor.delay', name: 'تأخر الحساس', sym: 'θs', unit: 's', tex: '\\theta_s', min: 0, max: 0.3, step: 0.01, fine: 0.01, group: 'الحساس', help: 'تأخر نقل القياس (يُقرَّب إلى عدد صحيح من العيّنات).' },
  fdist: { path: 'meta.f', name: 'تردد الهبّة', sym: 'f', unit: 'Hz', tex: 'f', min: 0.05, max: 5, step: 0.05, fine: 0.01, group: 'الطقس', help: 'تردد هبّة العاصفة الجيبية.' },
  u0: { path: 'ctrl.hoverBias', name: 'الأمر الثابت', sym: 'u0', unit: '', tex: 'u_0', min: 0, max: 60, step: 0.5, fine: 0.1, group: 'المتحكم', help: 'أمر ثابت يرسله المتحكم مهما قال القياس (الحلقة المفتوحة)، أو قاعدة يُضاف إليها التصحيح.' },
  relayHyst: { path: 'ctrl.relayHyst', name: 'هامش التبديل', sym: 'Δ', unit: '', tex: '\\Delta', min: 0, max: 2, step: 0.05, fine: 0.01, group: 'المتحكم', help: 'المرحِّل لا يقلب حالته حتى يخرج الخطأ عن ±Δ: أقل تبديلًا وأكبر تذبذبًا.' },
  relayD: { path: 'ctrl.relayD', name: 'سعة المرحِّل', sym: 'd', unit: '', tex: 'd', min: 0, max: 5, step: 0.1, fine: 0.02, group: 'المتحكم', help: 'المرحِّل يرسل u₀ + d أو u₀ − d.' },
  delay: { path: 'actuator.delay', name: 'تأخر المرحِّل', sym: 'θ', unit: 's', tex: '\\theta', min: 0, max: 0.3, step: 0.01, fine: 0.001, group: 'المنظومة', help: 'تأخر نقل خالص بين أمر المتحكم والمحرك.' },
  // book-auto: selector (override) control — the limit controller on the auxiliary measurement
  KpZ: { path: 'ctrl.KpZ', name: 'الكسب التناسبي لمتحكم الحد', sym: 'Kpz', unit: 'W/K', tex: 'K_{pz}', min: 0, max: 20, step: 0.5, fine: 0.1, group: 'الانتقاء', help: 'كم واطًا يُنقص متحكم الحد لكل درجة تقترب بها كتلة المسخّن من حدّها.' },
  KiZ: { path: 'ctrl.KiZ', name: 'الكسب التكاملي لمتحكم الحد', sym: 'Kiz', unit: 'W/(K·s)', tex: 'K_{iz}', min: 0, max: 2, step: 0.05, fine: 0.01, group: 'الانتقاء', help: 'سرعة نموّ ذاكرة متحكم الحد لكل درجة من الفرق عن الحد في كل ثانية.' },
};

export const CHOICES = {
  dSource: { path: 'ctrl.dSource', name: 'يعمل التفاضل على', options: [['measurement', 'القياس'], ['error', 'الخطأ']] },
  aw: { path: 'ctrl.aw', name: 'الحماية من تراكم التكامل', options: [['none', 'بلا حماية'], ['conditional', 'تكامل مشروط'], ['backcalc', 'حساب راجع']] },
  structure: { path: 'ctrl.structure', name: 'البنية', options: [['pid', 'PID مفرد'], ['cascade', 'تتالٍ']] },
  useI: { path: 'ctrl.useI', name: 'التكامل (I)', options: [[false, 'معطّل'], [true, 'يعمل']] },
  useD: { path: 'ctrl.useD', name: 'التفاضل (D)', options: [[false, 'معطّل'], [true, 'يعمل']] },
  schedule: { path: 'ctrl.schedule', name: 'جدولة الكسب', options: [[false, 'معطّلة'], [true, 'تعمل']] },
  bumpless: { path: 'ctrl.bumpless', name: 'التسليم بلا صدمة', options: [[false, 'معطّل'], [true, 'يعمل']] },
  mode: { path: 'ctrl.mode', name: 'النمط', options: [['manual', 'يدوي'], ['auto', 'آلي']] },
  // book-auto: selector (override) control
  ovStructure: { path: 'ctrl.structure', name: 'البنية', options: [['pid', 'متحكم الحرارة وحده'], ['override', 'مع متحكم الحد (انتقاء)']] },
  selector: { path: 'ctrl.selector', name: 'المنتقي', options: [['min', 'الأصغر (min)'], ['max', 'الأكبر (max)']] },
  track: { path: 'ctrl.track', name: 'تتبُّع الأمر المنتقى', options: [[false, 'معطّل'], [true, 'يعمل']] },
};

export function getPath(cfg, path) { return path.split('.').reduce((o, k) => o?.[k], cfg); }
export function setPath(cfg, path, v) { const [a, b] = path.split('.'); cfg[a] = { ...(cfg[a] || {}), [b]: v }; return cfg; }
// structure / schedule / handover choices used by chapter 12 are in CHOICES above.
export function quantize(v, step, min, max) { const q = Math.round((v - min) / step) * step + min; return Math.max(min, Math.min(max, Math.round(q * 1e6) / 1e6)); }
