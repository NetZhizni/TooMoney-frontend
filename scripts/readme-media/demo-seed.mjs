// A realistic, deterministic family dataset for the README screenshots.
//
// `seedDemo` runs INSIDE the page (Playwright serializes it with
// page.evaluate), after onboarding has created the default categories in
// offline mode. It writes straight into the app's IndexedDB ('toomoney'), the
// same tables Dexie reads, then the caller reloads the page. Nothing here may
// reference outer scope: everything it needs is inside the function.
//
// The data is relative to today, so a run months later still shows "this
// month" with half a month of operations, and a seeded PRNG keeps every run
// identical for the same day.
export async function seedDemo({ lang }) {
  const T = {
    en: {
      me: 'Andrii', partner: 'Olena',
      mainCard: 'Main card', cash: 'Cash', emergency: 'Emergency fund', vacationFund: 'Vacation 2027',
      lent: 'Lent to Max', partnerCard: 'Olena’s card', partnerDeposit: 'Olena’s deposit',
      subscriptions: 'Subscriptions', lunch: 'Lunch at work', clothing: 'Clothing & footwear',
      tagTrip: 'Kraków trip', tagXmas: 'Christmas', tagFreelance: 'Freelance',
      rent: 'Rent', utilities: 'Utilities', internet: 'Internet', mobile: 'Mobile plan', course: 'English course',
      coffee: 'Coffee to go', dinner: 'Dinner with friends', bizLunch: 'Business lunch', taxi: 'Taxi', metro: 'Metro pass',
      fuel: 'Fuel', service: 'Car service', haircut: 'Haircut', catFood: 'Cat food', vet: 'Vet', cinema: 'Cinema', concert: 'Concert',
      books: 'Books', hotel: 'Hotel', train: 'Train tickets', museum: 'Museum', interest: 'Interest', bonus: 'Year-end bonus', advance: 'Advance',
      maxLent: 'Max, until spring', maxBack: 'Max returned part', atm: 'ATM', topUp: 'Top-up for the trip',
      supermarket: 'Supermarket', pharmacy: 'Pharmacy', giftMom: 'Gift for mom', giftKids: 'Toys for the kids', manicure: 'Manicure',
      project: 'Landing page project', logo: 'Logo design',
    },
    uk: {
      me: 'Андрій', partner: 'Олена',
      mainCard: 'Основна картка', cash: 'Готівка', emergency: 'Подушка безпеки', vacationFund: 'Відпустка 2027',
      lent: 'Позичив Максу', partnerCard: 'Картка Олени', partnerDeposit: 'Депозит Олени',
      subscriptions: 'Підписки', lunch: 'Обід на роботі', clothing: 'Одяг і взуття',
      tagTrip: 'Поїздка до Кракова', tagXmas: 'Різдво', tagFreelance: 'Фриланс',
      rent: 'Оренда', utilities: 'Комунальні', internet: 'Інтернет', mobile: 'Мобільний зв’язок', course: 'Курси англійської',
      coffee: 'Кава з собою', dinner: 'Вечеря з друзями', bizLunch: 'Бізнес-ланч', taxi: 'Таксі', metro: 'Проїзний',
      fuel: 'Пальне', service: 'СТО', haircut: 'Стрижка', catFood: 'Корм для кота', vet: 'Ветеринар', cinema: 'Кіно', concert: 'Концерт',
      books: 'Книжки', hotel: 'Готель', train: 'Квитки на потяг', museum: 'Музей', interest: 'Відсотки', bonus: 'Річна премія', advance: 'Аванс',
      maxLent: 'Максу, до весни', maxBack: 'Макс повернув частину', atm: 'Банкомат', topUp: 'Поповнення на поїздку',
      supermarket: 'Супермаркет', pharmacy: 'Аптека', giftMom: 'Подарунок мамі', giftKids: 'Іграшки дітям', manicure: 'Манікюр',
      project: 'Проєкт лендингу', logo: 'Дизайн логотипа',
    },
  }[lang]

  // --- deterministic helpers ---
  let seed = 20261215
  const rnd = () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const between = (min, max, step = 1) => Math.round((min + rnd() * (max - min)) / step) * step
  const cents = (min, max) => Math.round((min + rnd() * (max - min)) * 100) / 100
  const chance = (p) => rnd() < p
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
  let idCounter = 0
  const id = () => `0193d000-0000-7000-8000-${(++idCounter).toString(16).padStart(12, '0')}`

  const USD = 45.38
  const EUR = 48.81
  const now = Date.now()
  const today = new Date()
  today.setHours(23, 59, 59, 999)
  const first = new Date(today.getFullYear(), today.getMonth() - 5, 1)
  const at = (d, h, m = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
  const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

  // --- IndexedDB plumbing (the app's Dexie database) ---
  const idb = await new Promise((resolve, reject) => {
    const req = indexedDB.open('toomoney')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const getAll = (store) =>
    new Promise((resolve, reject) => {
      const req = idb.transaction(store).objectStore(store).getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  const putAll = (store, rows) =>
    new Promise((resolve, reject) => {
      const tx = idb.transaction(store, 'readwrite')
      for (const row of rows) tx.objectStore(store).put(row)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })

  const ME = 'local'
  const PARTNER = '0193d000-0000-7000-8000-0000000fa111'

  // --- categories: the defaults onboarding made, found by their icon ---
  const existing = await getAll('categories')
  const cat = (kind, icon) => {
    const c = existing.find((x) => x.kind === kind && x.icon === icon && x.parentId == null)
    if (!c) throw new Error(`no default ${kind} category with icon ${icon}`)
    return c
  }
  const C = {
    groceries: cat('expense', 'mdiCartOutline'),
    cafes: cat('expense', 'mdiSilverwareForkKnife'),
    transport: cat('expense', 'mdiBus'),
    car: cat('expense', 'mdiCarOutline'),
    shopping: cat('expense', 'mdiShoppingOutline'),
    leisure: cat('expense', 'mdiTicketOutline'),
    travel: cat('expense', 'mdiAirplane'),
    gifts: cat('expense', 'mdiGiftOutline'),
    communication: cat('expense', 'mdiWifi'),
    home: cat('expense', 'mdiHomeOutline'),
    health: cat('expense', 'mdiMedicalBag'),
    selfDev: cat('expense', 'mdiSchoolOutline'),
    beauty: cat('expense', 'mdiSpa'),
    pets: cat('expense', 'mdiPaw'),
    salary: cat('income', 'mdiCashMultiple'),
    sideJob: cat('income', 'mdiBriefcaseOutline'),
    investments: cat('income', 'mdiChartLine'),
  }
  const sub = (parent, name, isDefault, order) => ({
    id: id(), ownerId: ME, name, kind: parent.kind, icon: parent.icon, color: parent.color, parentId: parent.id,
    archived: false, order, createdAt: now, updatedAt: now, ...(isDefault ? { isDefault: true } : {}),
  })
  const S = {
    lunch: sub(C.cafes, T.lunch, true, 0),
    clothing: sub(C.shopping, T.clothing, true, 0),
    subscriptions: sub(C.leisure, T.subscriptions, false, 0),
  }

  // --- family directory, accounts, tags ---
  const users = [
    { id: ME, displayName: T.me, photoUrl: null, color: '#2a78d6', joinOrder: 0 },
    { id: PARTNER, displayName: T.partner, photoUrl: null, color: '#db2777', joinOrder: 1 },
  ]
  let order = 0
  const account = (ownerId, name, type, currency, icon, color, initialBalance, extra = {}) => ({
    id: id(), ownerId, name, type, currency, icon, color, initialBalance, includeInTotal: type !== 'loan', archived: false,
    order: order++, createdAt: now, updatedAt: now, ...extra,
  })
  const goalDate = (monthsAhead) => new Date(today.getFullYear(), today.getMonth() + monthsAhead, 1).getTime()
  const A = {
    main: account(ME, T.mainCard, 'regular', 'UAH', 'mdiCreditCardOutline', '#2a78d6', 46000),
    cash: account(ME, T.cash, 'regular', 'UAH', 'mdiWalletOutline', '#1baf7a', 2400),
    revolut: account(ME, 'Revolut', 'regular', 'EUR', 'si:revolut', '#1e40af', 260),
    paypal: account(ME, 'PayPal', 'regular', 'USD', 'si:paypal', '#0284c7', 310),
    emergency: account(ME, T.emergency, 'savings', 'UAH', 'mdiPiggyBankOutline', '#16a34a', 42000, { goalAmount: 150000, goalDate: goalDate(9) }),
    vacation: account(ME, T.vacationFund, 'savings', 'USD', 'mdiBeach', '#0ea5e9', 600, { goalAmount: 2500, goalDate: goalDate(7) }),
    lent: account(ME, T.lent, 'loan', 'UAH', 'mdiHandshakeOutline', '#e34948', 0),
    partner: account(PARTNER, T.partnerCard, 'regular', 'UAH', 'mdiCreditCardOutline', '#db2777', 9500),
    partnerDeposit: account(PARTNER, T.partnerDeposit, 'savings', 'UAH', 'mdiBankOutline', '#9333ea', 30000),
  }
  const tag = (name, color) => ({ id: id(), ownerId: ME, name, color, createdAt: now, updatedAt: now })
  const TG = { trip: tag(T.tagTrip, '#2a78d6'), xmas: tag(T.tagXmas, '#db2777'), freelance: tag(T.tagFreelance, '#eda100') }

  // --- operations ---
  const txs = []
  const toBase = (amount, currency) => Math.round(amount * (currency === 'USD' ? USD : currency === 'EUR' ? EUR : 1) * 100) / 100
  const op = (type, ownerId, acc, date, amount, category, extra = {}) => {
    const { subcategory, note, tags, templateId, receiptId } = extra
    const row = {
      id: id(), ownerId, participantIds: [ownerId], type, date, accountId: acc.id, categoryId: category.id,
      subcategoryId: subcategory ? subcategory.id : null, amount, currency: acc.currency,
      toAmount: toBase(amount, acc.currency), toCurrency: 'UAH', createdAt: now, updatedAt: now,
    }
    if (note) row.note = note
    if (tags) row.tagIds = tags.map((t) => t.id)
    if (templateId) row.templateId = templateId
    if (receiptId) row.receiptId = receiptId
    txs.push(row)
    return row
  }
  const expense = (acc, date, amount, category, extra) => op('expense', acc.ownerId, acc, date, amount, category, extra)
  const income = (acc, date, amount, category, extra) => op('income', acc.ownerId, acc, date, amount, category, extra)
  const transfer = (from, to, date, amount, toAmount, extra = {}) => {
    const row = {
      id: id(), ownerId: from.ownerId, participantIds: [from.ownerId], type: 'transfer', date, accountId: from.id, toAccountId: to.id,
      amount, currency: from.currency, toAmount, toCurrency: to.currency, createdAt: now, updatedAt: now,
    }
    if (extra.note) row.note = extra.note
    if (extra.templateId) row.templateId = extra.templateId
    txs.push(row)
    return row
  }

  // --- recurring templates (their past operations are generated below) ---
  const nextOn = (day) => {
    const d = new Date(today.getFullYear(), today.getMonth(), day, 9)
    if (d.getTime() <= Date.now()) d.setMonth(d.getMonth() + 1)
    return d.getTime()
  }
  const template = (day, fields) => ({
    id: id(), ownerId: ME, frequency: 'monthly', interval: 1, startDate: at(new Date(first.getFullYear(), first.getMonth(), day), 9), endDate: null, active: true, createdAt: now, updatedAt: now, ...fields,
  })
  const R = {
    rent: template(1, { type: 'expense', accountId: A.main.id, categoryId: C.home.id, subcategoryId: null, amount: 14500, toAmount: 14500, toCurrency: 'UAH', currency: 'UAH', note: T.rent, nextDate: nextOn(1) }),
    internet: template(3, { type: 'expense', accountId: A.main.id, categoryId: C.communication.id, subcategoryId: null, amount: 300, toAmount: 300, toCurrency: 'UAH', currency: 'UAH', note: T.internet, nextDate: nextOn(3) }),
    mobile: template(3, { type: 'expense', accountId: A.main.id, categoryId: C.communication.id, subcategoryId: null, amount: 250, toAmount: 250, toCurrency: 'UAH', currency: 'UAH', note: T.mobile, nextDate: nextOn(3) }),
    netflix: template(12, { type: 'expense', accountId: A.main.id, categoryId: C.leisure.id, subcategoryId: S.subscriptions.id, amount: 299, toAmount: 299, toCurrency: 'UAH', currency: 'UAH', note: 'Netflix', nextDate: nextOn(12) }),
    spotify: template(18, { type: 'expense', accountId: A.revolut.id, categoryId: C.leisure.id, subcategoryId: S.subscriptions.id, amount: 6.99, toAmount: toBase(6.99, 'EUR'), toCurrency: 'UAH', currency: 'EUR', note: 'Spotify', nextDate: nextOn(18) }),
    savings: template(6, { type: 'transfer', accountId: A.main.id, toAccountId: A.emergency.id, amount: 10000, toAmount: 10000, toCurrency: 'UAH', currency: 'UAH', nextDate: nextOn(6) }),
    course: template(14, { type: 'expense', accountId: A.main.id, categoryId: C.selfDev.id, subcategoryId: null, amount: 1600, toAmount: 1600, toCurrency: 'UAH', currency: 'UAH', note: T.course, requireConfirm: true, nextDate: at(new Date(today.getFullYear(), today.getMonth(), 14), 9) }),
  }

  const receipts = []
  const receipt = (acc, date, merchant, lines) => {
    const receiptId = id()
    let total = 0
    lines.forEach(([category, amount, tags], i) => {
      total += amount
      expense(acc, date + i * 60000, amount, category, { receiptId, tags })
    })
    receipts.push({ id: receiptId, ownerId: acc.ownerId, merchant, date, currency: acc.currency, total: Math.round(total * 100) / 100, accountId: acc.id, createdAt: now, updatedAt: now })
  }

  const days = []
  for (let d = new Date(first); d <= today; d.setDate(d.getDate() + 1)) days.push(new Date(d))
  const lastMonthIndex = 5
  let fuelGap = 0
  for (const d of days) {
    const dom = d.getDate()
    const monthIndex = (d.getFullYear() - first.getFullYear()) * 12 + d.getMonth() - first.getMonth()
    const isDecember = d.getMonth() === 11
    const cardOrCash = () => (chance(0.85) ? A.main : A.cash)

    // Monthly fixed flows
    if (dom === 1) {
      expense(A.main, at(d, 9, 5), 14500, C.home, { note: T.rent, templateId: R.rent.id })
      income(A.emergency, at(d, 6), cents(190, 260), C.investments, { note: T.interest })
    }
    if (dom === 3) {
      expense(A.main, at(d, 9, 10), 300, C.communication, { note: T.internet, templateId: R.internet.id })
      expense(A.main, at(d, 9, 12), 250, C.communication, { note: T.mobile, templateId: R.mobile.id })
    }
    if (dom === 5) income(A.main, at(d, 10), 40000, C.salary)
    if (dom === 20) income(A.main, at(d, 10), 28000, C.salary, { note: T.advance })
    if (dom === 6) transfer(A.main, A.emergency, at(d, 11), 10000, 10000, { templateId: R.savings.id })
    if (dom === 10) {
      expense(A.main, at(d, 19, 30), between(1600, d.getMonth() >= 10 || d.getMonth() <= 1 ? 3400 : 2200, 10), C.home, { note: T.utilities })
      income(A.partner, at(d, 10), 36000, C.salary)
    }
    if (dom === 12) expense(A.main, at(d, 8), 299, C.leisure, { subcategory: S.subscriptions, note: 'Netflix', templateId: R.netflix.id })
    if (dom === 14 && monthIndex < lastMonthIndex) expense(A.main, at(d, 9), 1600, C.selfDev, { note: T.course, templateId: R.course.id })
    if (dom === 18) expense(A.revolut, at(d, 8), 6.99, C.leisure, { subcategory: S.subscriptions, note: 'Spotify', templateId: R.spotify.id })
    if (dom === 20) transfer(A.main, A.vacation, at(d, 12), 4500, Math.round((4500 / USD) * 100) / 100)
    if (dom === 15) transfer(A.main, A.cash, at(d, 13), 4000, 4000, { note: T.atm })
    if (dom === 21 && monthIndex % 2 === 1) {
      const usd = between(450, 900, 10)
      income(A.paypal, at(d, 16), usd, C.sideJob, { note: pick([T.project, T.logo]), tags: [TG.freelance] })
    }
    if (isDecember && dom === 5) income(A.main, at(d, 10, 5), 25000, C.salary, { note: T.bonus })

    // Everyday spending
    if (dom % 2 === 0 || chance(0.25)) expense(cardOrCash(), at(d, between(17, 20), between(0, 59)), between(180, 1000), C.groceries)
    if (chance(0.3)) {
      const lunch = chance(0.4)
      expense(chance(0.7) ? A.main : A.cash, at(d, lunch ? 13 : 9, between(0, 59)), lunch ? between(160, 320) : between(65, 140), C.cafes, lunch ? { subcategory: S.lunch } : { note: T.coffee })
    }
    if (d.getDay() === 6 && chance(0.6)) expense(A.main, at(d, 20, 15), between(600, 1400, 10), C.cafes, { note: T.dinner })
    if (chance(0.22)) expense(A.main, at(d, between(8, 22), between(0, 59)), between(120, 390), C.transport, { note: T.taxi })
    if (dom === 2) expense(A.main, at(d, 8, 40), 640, C.transport, { note: T.metro })
    if (++fuelGap >= 9) {
      fuelGap = between(0, 2)
      expense(A.main, at(d, 18, 20), between(1300, 1900, 10), C.car, { note: T.fuel })
    }
    if (chance(0.07)) expense(A.main, at(d, between(11, 20), between(0, 59)), between(450, 2900, 10), C.shopping, chance(0.4) ? { subcategory: S.clothing } : {})
    if (chance(0.04)) expense(A.main, at(d, 12, 30), between(250, 1500, 5), C.health)
    if (dom === 23) expense(A.main, at(d, 11), between(450, 700, 50), C.beauty, { note: T.haircut })
    if (dom === 8) expense(A.main, at(d, 18), between(780, 980, 10), C.pets, { note: T.catFood })
    if (chance(0.06)) expense(A.main, at(d, 19), between(300, 700, 10), C.leisure, { note: T.cinema })
    if (dom === 27 && chance(0.5)) expense(A.main, at(d, 15), between(300, 650, 10), C.selfDev, { note: T.books })

    // The partner's own everyday spending
    if (d.getDay() === 0 || (d.getDay() === 3 && chance(0.6))) expense(A.partner, at(d, 18, 30), between(400, 1500, 10), C.groceries)
    if (dom === 16) expense(A.partner, at(d, 15), 650, C.beauty, { note: T.manicure })
    if (dom === 11) transfer(A.partner, A.partnerDeposit, at(d, 12), 12000, 12000)
    if (chance(0.08)) expense(A.partner, at(d, 14), between(500, 3200, 10), C.shopping, chance(0.6) ? { subcategory: S.clothing } : {})
    if (chance(0.1)) expense(A.partner, at(d, 12, 40), between(90, 280), C.cafes)
  }

  // One-off stories
  const dayOf = (monthIndex, dom) => new Date(first.getFullYear(), first.getMonth() + monthIndex, dom)
  // A trip abroad, paid from the euro account, topped up from the hryvnia card
  transfer(A.main, A.revolut, at(dayOf(1, 10), 12), 25000, Math.round((25000 / EUR) * 100) / 100, { note: T.topUp })
  expense(A.revolut, at(dayOf(1, 14), 7, 30), 64, C.travel, { note: T.train, tags: [TG.trip] })
  expense(A.revolut, at(dayOf(1, 14), 15), 420, C.travel, { note: T.hotel, tags: [TG.trip] })
  for (let i = 0; i < 5; i++) expense(A.revolut, at(dayOf(1, 14 + i), 20), cents(18, 46), C.cafes, { note: T.dinner, tags: [TG.trip] })
  expense(A.revolut, at(dayOf(1, 16), 11), 22, C.leisure, { note: T.museum, tags: [TG.trip] })
  // Money lent to a friend, partly returned
  transfer(A.main, A.lent, at(dayOf(2, 9), 18), 5000, 5000, { note: T.maxLent })
  transfer(A.lent, A.main, at(dayOf(4, 21), 12), 2000, 2000, { note: T.maxBack })
  // Car service, a concert, a vet visit
  expense(A.main, at(dayOf(3, 11), 10), 4800, C.car, { note: T.service })
  expense(A.main, at(dayOf(2, 25), 19), 1200, C.leisure, { note: T.concert })
  expense(A.main, at(dayOf(4, 4), 17), 1400, C.pets, { note: T.vet })
  // Christmas shopping this month
  const xmas = [[2, 1800, T.giftKids], [4, 2300, T.giftMom], [9, 900, null], [13, 1450, null]]
  for (const [dom, amount, note] of xmas) if (dom <= today.getDate()) expense(A.main, at(dayOf(5, dom), 17), amount, C.gifts, { note: note ?? undefined, tags: [TG.xmas] })
  // Receipts split across categories
  receipt(A.main, at(dayOf(3, 19), 18, 40), T.supermarket, [[C.groceries, 1286.4], [C.beauty, 214.9], [C.home, 389]])
  receipt(A.main, at(dayOf(4, 22), 12, 10), T.pharmacy, [[C.health, 742.5], [C.beauty, 168]])
  const lastShop = Math.max(1, today.getDate() - 1)
  receipt(A.main, at(dayOf(5, lastShop), 19, 5), T.supermarket, [[C.groceries, 1143.7], [C.home, 256.3], [C.pets, 412], [C.gifts, 349, [TG.xmas]]])

  // --- budgets: the last three months and this one ---
  const plan = [
    [C.groceries, 11000], [C.cafes, 4500], [C.transport, 1800], [C.car, 5500], [C.shopping, 3500], [C.leisure, 2500],
    [C.home, 18000], [C.health, 1500], [C.beauty, 1000], [C.pets, 1200], [C.communication, 600], [C.selfDev, 2000],
    [C.gifts, 2000], [C.salary, 68000], [C.sideJob, 15000],
  ]
  const budgets = []
  for (let back = 3; back >= 0; back--) {
    const month = monthKey(new Date(today.getFullYear(), today.getMonth() - back, 1))
    for (const [category, amount] of plan) {
      const value = back === 0 && category === C.gifts ? 8000 : back === 0 && category === C.salary ? 93000 : amount
      budgets.push({ id: id(), ownerId: ME, categoryId: category.id, amount: value, currency: 'UAH', period: 'monthly', month, createdAt: now, updatedAt: now })
    }
  }

  await putAll('users', users)
  await putAll('categories', Object.values(S))
  await putAll('accounts', Object.values(A))
  await putAll('tags', Object.values(TG))
  await putAll('recurringTemplates', Object.values(R))
  await putAll('receipts', receipts)
  await putAll('transactions', txs)
  await putAll('budgets', budgets)
  idb.close()
  return { transactions: txs.length, receipts: receipts.length, budgets: budgets.length }
}
