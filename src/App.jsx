
import { useEffect, useMemo, useRef, useState } from 'react'
import { connectTelegram, saveGame } from './supabase'
import './App.css'

const TEN_MINUTES = 10 * 60 * 1000
const TWELVE_HOURS = 12 * 60 * 60 * 1000

const CASES = [
  { id: 'starter', name: 'STARTER', price: 100, level: 1 },
  { id: 'silver', name: 'SILVER', price: 300, level: 1 },
  { id: 'gold', name: 'GOLD', price: 700, level: 1 },
  { id: 'legendary', name: 'LEGENDARY', price: 1800, level: 5 },
  { id: 'mythic', name: 'MYTHIC', price: 5000, level: 10 },
]

const RARITIES = [
  { id: 'basic', name: 'Базовая', color: '#929292', value: 10, luck: 0, income: 1 },
  { id: 'uncommon', name: 'Необычная', color: '#55b879', value: 25, luck: 1, income: 2 },
  { id: 'rare', name: 'Редкая', color: '#4799ee', value: 60, luck: 2, income: 3 },
  { id: 'unique', name: 'Уникальная', color: '#a16be8', value: 150, luck: 4, income: 4 },
  { id: 'legendary', name: 'Легендарная', color: '#f0a33c', value: 400, luck: 7, income: 6 },
  { id: 'mythic', name: 'Мифическая', color: '#ef4c9a', value: 1200, luck: 10, income: 9 },
  { id: 'ultra', name: 'УЛЬТРА', color: '#ff3030', value: 0, luck: 15, income: 12 },
  { id: 'exclusive', name: 'ЭКСКЛЮЗИВ', color: '#f5d76e', value: 0, luck: 20, income: 15 },
]

const ITEM_NAMES = {
  basic: ['Старая монета', 'Ржавый ключ', 'Потёртый жетон', 'Осколок камня'],
  uncommon: ['Зелёный кристалл', 'Серебряный жетон', 'Лесной амулет'],
  rare: ['Сапфировый клинок', 'Лунный камень', 'Кристалл удачи'],
  unique: ['Корона теней', 'Золотой талисман', 'Душа дракона'],
  legendary: ['Пылающий феникс', 'Королевский меч', 'Сердце титана'],
  mythic: ['Око вечности', 'Крылья хаоса', 'Сфера богов'],
  ultra: ['КРАСНЫЙ ФАНТОМ', 'АБСОЛЮТ'],
  exclusive: ['Золотой призрак', 'Корона сезона', 'Сердце вечности'],
}

const ODDS = {
  starter: [75, 20, 4, 0.8, 0.18, 0.019, 0.001],
  silver: [45, 32, 16, 5, 1.6, 0.38, 0.02],
  gold: [25, 32, 25, 12, 4.5, 1.4, 0.1],
  legendary: [10, 20, 28, 23, 14, 4.5, 0.5],
  mythic: [3, 10, 22, 27, 24, 12, 2],
}

const INITIAL = {
  coins: 1500,
  level: 1,
  experience: 0,
  inventory: [],
  equipped: [],
  cases: {},
  opened: 0,
  history: [],
  lastStarterAt: 0,
}

const NAV = [
  ['cases', 'Кейсы', '▣'],
  ['inventory', 'Инвентарь', '◈'],
  ['home', 'Главная', '⌂'],
  ['bank', 'Банк', '◉'],
  ['rating', 'Рейтинг', '♛'],
  ['profile', 'Профиль', '●'],
]

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem('rarity-world-v2'))
    return saved ? { ...INITIAL, ...saved } : INITIAL
  } catch {
    return INITIAL
  }
}

function normalizeGame(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    return { ...INITIAL }
  }

  return {
    ...INITIAL,
    ...saved,
    inventory: Array.isArray(saved.inventory) ? saved.inventory : [],
    equipped: Array.isArray(saved.equipped) ? saved.equipped : [],
    cases: saved.cases && typeof saved.cases === 'object' ? saved.cases : {},
    history: Array.isArray(saved.history) ? saved.history : [],
  }
}

function App() {
  const [game, setGame] = useState(loadGame)
  const [page, setPage] = useState('home')
  const [selectedCase, setSelectedCase] = useState('starter')
  const [quantity, setQuantity] = useState(1)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [inventoryTab, setInventoryTab] = useState('items')
  const [results, setResults] = useState([])
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState(Date.now())

  const [serverStatus, setServerStatus] = useState('connecting')
  const [serverPlayer, setServerPlayer] = useState(null)
  const [syncStatus, setSyncStatus] = useState('waiting')
  const [gameReady, setGameReady] = useState(false)

  const saveTimer = useRef(null)
  const saveQueue = useRef(Promise.resolve())

  const telegramUser = window.Telegram?.WebApp?.initDataUnsafe?.user

  const playerName = telegramUser?.username
    ? `@${telegramUser.username}`
    : telegramUser?.first_name || 'Player_001'

  const formattedCoins = game.coins.toLocaleString('ru-RU')

  const rarity = id => RARITIES.find(r => r.id === id) || RARITIES[0]

  function log(operation, amount, description) {
    return {
      id: uid(),
      operation,
      amount,
      description,
      date: new Date().toLocaleString(),
    }
  }

  function notify(message) {
    setNotice(message)
    setTimeout(() => setNotice(''), 3000)
  }

  // Подключение к Telegram и загрузка облачного сохранения
  useEffect(() => {
    let cancelled = false

    async function connect() {
      try {
        setServerStatus('connecting')
        setSyncStatus('waiting')

        const result = await connectTelegram()

        if (cancelled) return

        setServerPlayer(result.player || result)
        setServerStatus('connected')

        const cloudGame = result.game_state
        const hasCloudSave =
          cloudGame &&
          typeof cloudGame === 'object' &&
          !Array.isArray(cloudGame) &&
          Object.keys(cloudGame).length > 0

        if (hasCloudSave) {
          // Если облачное сохранение есть — используем его
          setGame(normalizeGame(cloudGame))
          setSyncStatus('synced')
        } else {
          // Если облачного сохранения ещё нет — переносим локальный прогресс
          const localGame = loadGame()
          setGame(normalizeGame(localGame))
          setSyncStatus('saving')
        }

        setGameReady(true)
      } catch (error) {
        if (cancelled) return

        console.error('Supabase connection error:', error)
        setServerStatus('error')
        setSyncStatus('offline')
        setGameReady(true)
        setNotice(error.message || 'Ошибка подключения к серверу')
      }
    }

    connect()

    return () => {
      cancelled = true
    }
  }, [])

  // Локальная копия остаётся на устройстве как резервная
  useEffect(() => {
    if (!gameReady) return

    try {
      localStorage.setItem('rarity-world-v2', JSON.stringify(game))
    } catch (error) {
      console.error('Local save error:', error)
    }
  }, [game, gameReady])

  // Автоматическая отправка изменений в облако
  useEffect(() => {
    if (!gameReady || serverStatus !== 'connected') return

    setSyncStatus('saving')

    if (saveTimer.current) {
      clearTimeout(saveTimer.current)
    }

    const snapshot = JSON.parse(JSON.stringify(game))

    saveTimer.current = setTimeout(() => {
      saveQueue.current = saveQueue.current
        .catch(() => {})
        .then(async () => {
          try {
            await saveGame(snapshot)
            setSyncStatus('synced')
          } catch (error) {
            console.error('Cloud save error:', error)
            setSyncStatus('error')
          }
        })
    }, 800)

    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current)
      }
    }
  }, [game, gameReady, serverStatus])

  useEffect(() => {
    function processEconomy() {
      const now = Date.now()
      setClock(now)

      setGame(prev => {
        let next = { ...prev }
        let changed = false
        let bonusCoins = 0
        let newHistory = [...prev.history]

        const lastStarter = Number(prev.lastStarterAt) || 0

        if (now - lastStarter >= TWELVE_HOURS) {
          next.cases = {
            ...next.cases,
            starter: (next.cases.starter || 0) + 1,
          }
          next.lastStarterAt = now
          newHistory.unshift(log('bonus', 0, 'Бесплатный STARTER за 12 часов'))
          changed = true
        }

        const updatedInventory = prev.inventory.map(item => {
          const income = rarity(item.rarity).income * (item.level || 1)
          const incomeAt = Number(item.incomeAt) || Number(item.createdAt) || now
          const intervals = Math.floor((now - incomeAt) / TEN_MINUTES)

          if (intervals <= 0) {
            return item.incomeAt ? item : { ...item, incomeAt }
          }

          const earned = intervals * income
          bonusCoins += earned
          changed = true

          return {
            ...item,
            incomeAt: incomeAt + intervals * TEN_MINUTES,
          }
        })

        if (bonusCoins > 0) {
          next.coins = prev.coins + bonusCoins
          newHistory.unshift(log('income', bonusCoins, 'Пассивный доход предметов'))
        }

        if (updatedInventory !== prev.inventory) {
          next.inventory = updatedInventory
        }

        if (changed) {
          next.history = newHistory.slice(0, 100)
          return next
        }

        return prev
      })
    }

    processEconomy()
    const timer = setInterval(processEconomy, 15000)

    return () => clearInterval(timer)
  }, [])

  const luck = game.inventory
    .filter(item => game.equipped.includes(item.id))
    .reduce((sum, item) => sum + rarity(item.rarity).luck * item.level, 0)

  const totalItems = game.inventory.length
  const totalCases = Object.values(game.cases).reduce((a, b) => a + b, 0)

  const totalIncome = game.inventory.reduce(
    (sum, item) => sum + rarity(item.rarity).income * item.level,
    0
  )

  const nextStarter = Number(game.lastStarterAt || 0) + TWELVE_HOURS
  const starterRemaining = Math.max(0, nextStarter - clock)

  function formatTime(ms) {
    const hours = Math.floor(ms / 3600000)
    const minutes = Math.floor((ms % 3600000) / 60000)
    const seconds = Math.floor((ms % 60000) / 1000)
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }

  const filteredItems = useMemo(() => game.inventory.filter(item => {
    const matchesRarity = filter === 'all' || item.rarity === filter
    const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase())
    return matchesRarity && matchesSearch
  }), [game.inventory, filter, search])

  function getAdjustedOdds(caseId) {
    const base = ODDS[caseId]
    const multiplier = 1 + Math.min(luck, 50) * 0.012

    const adjusted = base.map((value, index) => {
      if (index < 2) return value / multiplier
      return value * Math.pow(multiplier, index * 0.55)
    })

    const total = adjusted.reduce((a, b) => a + b, 0)
    return adjusted.map(value => value / total * 100)
  }

  function buyCase(data) {
    if (game.level < data.level) {
      return notify(`Требуется уровень ${data.level}`)
    }

    if (game.coins < data.price) {
      return notify('Недостаточно монет')
    }

    setGame(prev => ({
      ...prev,
      coins: prev.coins - data.price,
      cases: {
        ...prev.cases,
        [data.id]: (prev.cases[data.id] || 0) + 1,
      },
      history: [
        log('buy', -data.price, `Покупка ${data.name}`),
        ...prev.history,
      ],
    }))

    notify('Кейс добавлен в инвентарь')
  }

  function roll(caseId) {
    const odds = getAdjustedOdds(caseId)
    let random = Math.random() * 100

    for (let i = 0; i < odds.length; i++) {
      random -= odds[i]
      if (random <= 0) return RARITIES[i]
    }

    return RARITIES[0]
  }

  function openCases() {
    const count = Math.min(3, quantity)

    if ((game.cases[selectedCase] || 0) < count) {
      return notify('Недостаточно кейсов')
    }

    const caseData = CASES.find(c => c.id === selectedCase)

    const drops = Array.from({ length: count }, () => {
      const dropped = roll(selectedCase)
      const names = ITEM_NAMES[dropped.id]

      return {
        id: uid(),
        name: names[Math.floor(Math.random() * names.length)],
        rarity: dropped.id,
        level: 1,
        caseName: caseData.name,
        createdAt: Date.now(),
        incomeAt: Date.now(),
      }
    })

    setGame(prev => {
      const experience = prev.experience + count * 10

      return {
        ...prev,
        cases: {
          ...prev.cases,
          [selectedCase]: prev.cases[selectedCase] - count,
        },
        inventory: [...prev.inventory, ...drops],
        opened: prev.opened + count,
        experience,
        level: Math.floor(experience / 100) + 1,
      }
    })

    setResults(drops)
  }

  function equip(item) {
    const active = game.equipped.includes(item.id)

    if (!active && game.equipped.length >= 5) {
      return notify('Максимум 5 предметов экипировки')
    }

    setGame(prev => ({
      ...prev,
      equipped: active
        ? prev.equipped.filter(id => id !== item.id)
        : [...prev.equipped, item.id],
    }))
  }

  function sell(item) {
    if (['ultra', 'exclusive'].includes(item.rarity)) {
      return notify('Этот предмет нельзя продать')
    }

    const value = rarity(item.rarity).value * item.level

    setGame(prev => ({
      ...prev,
      coins: prev.coins + value,
      inventory: prev.inventory.filter(i => i.id !== item.id),
      equipped: prev.equipped.filter(id => id !== item.id),
      history: [
        log('sell', value, `Продажа: ${item.name}`),
        ...prev.history,
      ],
    }))

    notify(`+${value} монет`)
  }

  function merge(first, second) {
    if (
      !first || !second ||
      first.id === second.id ||
      first.name !== second.name ||
      first.rarity !== second.rarity ||
      first.level !== second.level ||
      first.level >= 3 ||
      ['ultra', 'exclusive'].includes(first.rarity)
    ) {
      return notify('Эти предметы нельзя объединить')
    }

    const merged = {
      ...first,
      id: uid(),
      level: first.level + 1,
      createdAt: Date.now(),
      incomeAt: Date.now(),
    }

    setGame(prev => ({
      ...prev,
      inventory: [
        ...prev.inventory.filter(i => i.id !== first.id && i.id !== second.id),
        merged,
      ],
      equipped: prev.equipped.filter(id => id !== first.id && id !== second.id),
    }))

    notify(`Успешное объединение! Уровень ${merged.level}`)
  }

  const mergePairs = useMemo(() => {
    const groups = {}

    game.inventory.forEach(item => {
      if (item.level >= 3 || ['ultra', 'exclusive'].includes(item.rarity)) return

      const key = `${item.name}-${item.rarity}-${item.level}`
      groups[key] ||= []
      groups[key].push(item)
    })

    return Object.values(groups).filter(group => group.length >= 2)
  }, [game.inventory])

  function resetGame() {
    if (!confirm('Удалить весь игровой прогресс?')) return

    setGame({ ...INITIAL })
    setResults([])
    notify('Прогресс сброшен')
  }

  function Home() {
    const odds = getAdjustedOdds(selectedCase)

    return (
      <section className="home-page">
        <div className="home-intro">
          <p className="eyebrow">WELCOME TO YOUR COLLECTION</p>
          <h1>RARITY <span>WORLD</span></h1>
          <p>Собирай редкие предметы. Испытай свою удачу.</p>
        </div>

        <div className="home-player-stats">
          <div>
            <span>УРОВЕНЬ</span>
            <strong>{game.level}</strong>
          </div>
          <div>
            <span>МОНЕТЫ</span>
            <strong>{formattedCoins}</strong>
          </div>
          <div>
            <span>УДАЧА</span>
            <strong>+{luck}%</strong>
          </div>
        </div>

        <div className="home-play">
          <div className="play-decoration">◈</div>
          <p>ТВОЯ СЛЕДУЮЩАЯ НАХОДКА ЖДЁТ</p>
          <button className="home-open-button" onClick={() => setPage('cases')}>
            ВЫБРАТЬ КЕЙСЫ <span>→</span>
          </button>
          <small>Все купленные кейсы хранятся в инвентаре</small>
        </div>

        <div className="panel starter-bonus">
          <div>
            <span className="eyebrow">БЕСПЛАТНАЯ НАГРАДА</span>
            <h2>STARTER КАЖДЫЕ 12 ЧАСОВ</h2>
            <p className="muted">
              В инвентаре: {game.cases.starter || 0} STARTER
            </p>
          </div>
          <div className="starter-timer">
            {starterRemaining === 0 ? 'ГОТОВО' : formatTime(starterRemaining)}
          </div>
        </div>

        <div className="panel income-panel">
          <span className="eyebrow">ПАССИВНЫЙ ДОХОД</span>
          <strong>+{totalIncome} <small>монет / 10 минут</small></strong>
          <p className="muted">Твои предметы приносят монеты автоматически.</p>
        </div>

        <div className="home-section">
          <div className="section-heading">
            <h2>ШАНСЫ ВЫПАДЕНИЯ</h2>
            <p>Вероятности выбранного кейса с учётом экипировки.</p>
          </div>

          <div className="home-case-select">
            {CASES.map(item => (
              <button
                key={item.id}
                className={selectedCase === item.id ? 'active' : ''}
                onClick={() => setSelectedCase(item.id)}
              >
                {item.name}
              </button>
            ))}
          </div>

          <div className="odds-list">
            {RARITIES.filter(item => item.id !== 'exclusive').map((item, index) => (
              <div className="odds-row" key={item.id}>
                <div className="odds-name">
                  <span className="rarity-dot" style={{ background: item.color }} />
                  <span style={{ color: item.color }}>{item.name}</span>
                </div>
                <div className="odds-bar">
                  <div style={{ width: `${odds[index]}%`, background: item.color }} />
                </div>
                <strong>
                  {odds[index] < 0.01 ? '<0.01' : odds[index].toFixed(2)}%
                </strong>
              </div>
            ))}
            <div className="exclusive-note">
              <span>◆ ЭКСКЛЮЗИВ</span>
              <strong>Только в специальных сезонах</strong>
            </div>
          </div>

          <p className="odds-footnote">
            Сумма вероятностей составляет 100%. Удача действует только от экипированных предметов.
          </p>
        </div>

        <div className="home-section">
          <div className="section-heading">
            <h2>КОЛЛЕКЦИЯ РЕДКОСТЕЙ</h2>
            <p>Предметы, которые можно обнаружить в Rarity World.</p>
          </div>

          <div className="rarity-catalog">
            {RARITIES.map(item => (
              <article
                className="rarity-catalog-card"
                key={item.id}
                style={{ '--rarity': item.color }}
              >
                <div className="catalog-top">
                  <span className="rarity-dot" />
                  <span>{item.name.toUpperCase()}</span>
                </div>

                <div className="catalog-items">
                  {ITEM_NAMES[item.id].map(name => (
                    <div key={name}>{name}</div>
                  ))}
                </div>

                <div className="catalog-bottom">
                  <span>БОНУС УДАЧИ</span>
                  <strong>+{item.luck}%</strong>
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className="home-footer">
          RARITY WORLD · YOUR COLLECTION. YOUR LEGEND.
        </div>
      </section>
    )
  }

  function Cases() {
    return (
      <section className="page">
        <PageTitle title="МАГАЗИН КЕЙСОВ" subtitle="Покупай кейсы. Открывай их в инвентаре." />

        <div className="case-grid">
          {CASES.map(data => (
            <article
              key={data.id}
              className={`case-card ${selectedCase === data.id ? 'chosen' : ''}`}
              onClick={() => setSelectedCase(data.id)}
            >
              <div className="case-symbol">▣</div>
              <h3>{data.name}</h3>
              <p>{data.price.toLocaleString()} <small>COINS</small></p>

              {data.level > 1 && <small>Уровень {data.level}+</small>}

              <button
                className="primary"
                onClick={e => {
                  e.stopPropagation()
                  buyCase(data)
                }}
              >
                КУПИТЬ
              </button>

              <div className="muted tiny">
                В инвентаре: {game.cases[data.id] || 0}
              </div>
            </article>
          ))}
        </div>

        <button className="primary large" onClick={() => {
          setInventoryTab('cases')
          setPage('inventory')
        }}>
          ПЕРЕЙТИ В ИНВЕНТАРЬ
        </button>
      </section>
    )
  }

  function Inventory() {
    return (
      <section className="page">
        <PageTitle
          title="ИНВЕНТАРЬ"
          subtitle={`${totalItems} предметов · ${totalCases} кейсов · Доход ${totalIncome}/10 мин.`}
        />

        <div className="inventory-tabs">
          <button
            className={inventoryTab === 'items' ? 'active' : ''}
            onClick={() => setInventoryTab('items')}
          >
            ПРЕДМЕТЫ ({totalItems})
          </button>
          <button
            className={inventoryTab === 'cases' ? 'active' : ''}
            onClick={() => setInventoryTab('cases')}
          >
            КЕЙСЫ ({totalCases})
          </button>
          <button
            className={inventoryTab === 'merge' ? 'active' : ''}
            onClick={() => setInventoryTab('merge')}
          >
            ОБЪЕДИНЕНИЕ
          </button>
        </div>

        {inventoryTab === 'cases' && (
          <>
            <div className="section-heading">
              <h2>ТВОИ КЕЙСЫ</h2>
              <p>Выбери кейс и открой его прямо здесь.</p>
            </div>

            <div className="case-grid">
              {CASES.map(data => (
                <article
                  className={`case-card ${selectedCase === data.id ? 'chosen' : ''}`}
                  key={data.id}
                  onClick={() => setSelectedCase(data.id)}
                >
                  <div className="case-symbol">▣</div>
                  <h3>{data.name}</h3>
                  <strong>×{game.cases[data.id] || 0}</strong>

                  <button
                    className={selectedCase === data.id ? 'primary' : 'secondary'}
                    onClick={() => setSelectedCase(data.id)}
                  >
                    ВЫБРАТЬ
                  </button>
                </article>
              ))}
            </div>

            <div className="panel opening">
              <h2>ОТКРЫТИЕ КЕЙСОВ</h2>
              <p className="muted">
                {selectedCase.toUpperCase()} · В наличии: {game.cases[selectedCase] || 0}
              </p>

              <div className="quantity">
                {[1, 2, 3].map(n => (
                  <button
                    key={n}
                    className={quantity === n ? 'selected' : ''}
                    onClick={() => setQuantity(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>

              <button className="primary large" onClick={openCases}>
                ОТКРЫТЬ {quantity}
              </button>
            </div>
          </>
        )}

        {inventoryTab === 'items' && (
          <>
            <div className="filters">
              <input
                placeholder="Поиск предмета..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />

              <select value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="all">Все редкости</option>
                {RARITIES.map(r => (
                  <option value={r.id} key={r.id}>{r.name}</option>
                ))}
              </select>
            </div>

            {filteredItems.length === 0 ? (
              <div className="empty">Предметов пока нет. Открой свой первый кейс!</div>
            ) : (
              <div className="item-grid">
                {filteredItems.map(item => {
                  const info = rarity(item.rarity)
                  const active = game.equipped.includes(item.id)
                  const protectedItem = ['ultra', 'exclusive'].includes(item.rarity)
                  const itemIncome = info.income * item.level

                  return (
                    <article
                      className="item-card"
                      key={item.id}
                      style={{ '--rarity': info.color }}
                    >
                      <div className="item-top">
                        <span>{info.name}</span>
                        <span>LV.{item.level}</span>
                      </div>

                      <div className="item-icon">◈</div>
                      <h3>{item.name}</h3>
                      <p>Удача +{info.luck * item.level}%</p>
                      <p className="item-income">+{itemIncome} монет / 10 мин.</p>

                      <button
                        className={active ? 'secondary' : 'primary'}
                        onClick={() => equip(item)}
                      >
                        {active ? 'СНЯТЬ' : 'ЭКИПИРОВАТЬ'}
                      </button>

                      {!protectedItem && (
                        <button className="ghost" onClick={() => sell(item)}>
                          ПРОДАТЬ · {info.value * item.level}
                        </button>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </>
        )}

        {inventoryTab === 'merge' && (
          <div className="panel merge-panel">
            <h2>ОБЪЕДИНЕНИЕ ПРЕДМЕТОВ</h2>
            <p className="muted">
              Два одинаковых предмета одного уровня превращаются в один следующего уровня.
              Максимальный уровень — III.
            </p>

            {mergePairs.length === 0 ? (
              <p className="empty">Пока нет подходящих пар для объединения.</p>
            ) : (
              mergePairs.map(pair => (
                <div className="merge-row" key={pair[0].id}>
                  <div>
                    <b>{pair[0].name}</b>
                    <small>
                      {rarity(pair[0].rarity).name} · Уровень {pair[0].level}
                    </small>
                  </div>
                  <button className="primary" onClick={() => merge(pair[0], pair[1])}>
                    ОБЪЕДИНИТЬ
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    )
  }

  function Bank() {
    return (
      <section className="page">
        <PageTitle title="БАНК" subtitle="Баланс и история операций." />

        <div className="balance panel">
          <span>ТВОЙ БАЛАНС</span>
          <strong>
            <span className="coin-icon">C</span>
            {formattedCoins} <small>COINS</small>
          </strong>
        </div>

        <div className="panel income-panel">
          <span className="eyebrow">ПАССИВНЫЙ ДОХОД</span>
          <strong>+{totalIncome} <small>монет / 10 минут</small></strong>
          <p className="muted">Доход поступает автоматически за время отсутствия в игре.</p>
        </div>

        <div className="panel">
          <h2>ИСТОРИЯ ОПЕРАЦИЙ</h2>

          {game.history.length === 0 ? (
            <p className="empty">Операций пока нет.</p>
          ) : (
            game.history.slice(0, 30).map(entry => (
              <div className="history-row" key={entry.id}>
                <div>
                  <b>{entry.description}</b>
                  <small>{entry.date}</small>
                </div>
                <strong className={entry.amount > 0 ? 'positive' : entry.amount < 0 ? 'negative' : ''}>
                  {entry.amount > 0 ? '+' : ''}{entry.amount}
                </strong>
              </div>
            ))
          )}
        </div>
      </section>
    )
  }

  function Profile() {
    return (
      <section className="page">
        <PageTitle title="ПРОФИЛЬ ИГРОКА" />

        <div className="profile-box panel">
          <div className="avatar">{playerName.charAt(0).toUpperCase()}</div>
          <h2>{playerName}</h2>
          <p className="muted">Уровень {game.level}</p>

          <div className="account-balance">
            <span>БАЛАНС АККАУНТА</span>
            <strong>
              <span className="coin-icon">C</span>
              {formattedCoins} <small>COINS</small>
            </strong>
          </div>

          <div style={{ marginTop: 16, fontSize: 13 }}>
            {serverStatus === 'connecting' && (
              <span>⏳ Подключаем аккаунт к серверу...</span>
            )}
            {serverStatus === 'connected' && (
              <span style={{ color: '#55b879' }}>● Аккаунт подключён к серверу</span>
            )}
            {serverStatus === 'error' && (
              <span style={{ color: '#ff6464' }}>● Ошибка подключения к серверу</span>
            )}
          </div>

          <div style={{ marginTop: 10, fontSize: 13 }}>
            {syncStatus === 'waiting' && <span>⏳ Ожидание облачного сохранения...</span>}
            {syncStatus === 'saving' && <span>⏳ Сохраняем прогресс...</span>}
            {syncStatus === 'synced' && (
              <span style={{ color: '#55b879' }}>● Прогресс сохранён в облаке</span>
            )}
            {syncStatus === 'error' && (
              <span style={{ color: '#ff6464' }}>● Не удалось сохранить прогресс</span>
            )}
            {syncStatus === 'offline' && (
              <span style={{ color: '#ff6464' }}>● Игра работает без облачного сохранения</span>
            )}
          </div>
        </div>

        <div className="dashboard-stats">
          <Stat label="ОТКРЫТО КЕЙСОВ" value={game.opened} />
          <Stat label="ПРЕДМЕТОВ" value={totalItems} />
          <Stat label="ОПЫТ" value={game.experience} />
          <Stat label="ДОХОД / 10 МИН." value={totalIncome} />
        </div>

        <button className="ghost danger" onClick={resetGame}>
          СБРОСИТЬ ПРОГРЕСС
        </button>
      </section>
    )
  }

  function Rating() {
    return (
      <section className="page">
        <PageTitle title="РЕЙТИНГ" subtitle="Глобальный рейтинг появится после подключения сервера." />
        <div className="empty">СКОРО</div>
      </section>
    )
  }

  const pages = {
    home: <Home />,
    cases: <Cases />,
    inventory: <Inventory />,
    bank: <Bank />,
    profile: <Profile />,
    rating: <Rating />,
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">RARITY<span>WORLD</span></div>

        <div className="top-actions">
          <button className="user-button" onClick={() => setPage('profile')}>
            {playerName}
          </button>

          <button className="top-balance" onClick={() => setPage('bank')}>
            <span className="coin-icon">C</span>
            {formattedCoins}
          </button>
        </div>
      </header>

      <div style={{
        textAlign: 'center',
        fontSize: 12,
        padding: '6px 10px',
        color: serverStatus === 'connected'
          ? syncStatus === 'error'
            ? '#ff6464'
            : '#55b879'
          : serverStatus === 'error'
            ? '#ff6464'
            : '#929292'
      }}>
        {serverStatus === 'connecting' && '⏳ Подключение к серверу...'}
        {serverStatus === 'connected' && syncStatus === 'saving' && '⏳ Сохранение прогресса...'}
        {serverStatus === 'connected' && syncStatus === 'synced' && '● Прогресс сохранён в облаке'}
        {serverStatus === 'connected' && syncStatus === 'error' && '● Ошибка облачного сохранения'}
        {serverStatus === 'error' && '● Нет подключения к серверу'}
      </div>

      {pages[page]}

      <nav className="bottom-nav">
        {NAV.map(([id, label, icon]) => (
          <button
            key={id}
            className={page === id ? 'active' : ''}
            onClick={() => setPage(id)}
          >
            <span>{icon}</span>
            {label}
          </button>
        ))}
      </nav>

      {notice && <div className="toast">{notice}</div>}

      {results.length > 0 && (
        <div className="overlay" onClick={() => setResults([])}>
          <div className="result-modal" onClick={e => e.stopPropagation()}>
            <p className="eyebrow">RARITY WORLD</p>
            <h2>ТВОЯ НАХОДКА</h2>

            <div className="result-grid">
              {results.map(item => (
                <div
                  className="result-item"
                  key={item.id}
                  style={{ '--rarity': rarity(item.rarity).color }}
                >
                  <span>{rarity(item.rarity).name}</span>
                  <strong>{item.name}</strong>
                  <small>УРОВЕНЬ I</small>
                </div>
              ))}
            </div>

            <button className="primary large" onClick={() => setResults([])}>
              ПРОДОЛЖИТЬ
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function PageTitle({ title, subtitle }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
  )
}

export default App
