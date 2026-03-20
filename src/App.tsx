import { useEffect, useMemo, useState } from 'react'
import { getToken, request, setToken } from './api'

type AdminUser = {
  id: number
  username: string
  nickname: string
}

type LoginResp = {
  token: string
  expiresIn: number
  user: AdminUser
}

type Teacher = {
  id: number
  username: string
  nickname: string
  status: number
  licenseExpiresAt?: string | null
  createdAt?: string
  lastLoginAt?: string | null
}

type ActivationCode = {
  id: number
  code: string
  used: number
  validDays?: number | null
  usedBy?: number | null
  usedByUsername?: string | null
  usedByNickname?: string | null
  usedAt?: string | null
  createdAt?: string
}

type ActivationCodePage = {
  list: ActivationCode[]
  total: number
  page: number
  pageSize: number
}

type AuditLog = {
  id: number
  operatorUsername: string
  action: string
  targetType: string
  targetId: string
  detailJson: string
  createdAt?: string
}

function formatDate(value?: string | null) {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`
}

export default function App() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null)

  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [codes, setCodes] = useState<ActivationCode[]>([])
  const [logs, setLogs] = useState<AuditLog[]>([])

  const [teacherKeyword, setTeacherKeyword] = useState('')
  const [codeKeyword, setCodeKeyword] = useState('')
  const [debouncedTeacherKeyword, setDebouncedTeacherKeyword] = useState('')
  const [debouncedCodeKeyword, setDebouncedCodeKeyword] = useState('')
  const [used, setUsed] = useState<'all' | '0' | '1'>('all')
  const [codePeriodFilter, setCodePeriodFilter] = useState<'ALL' | 'DAY1' | 'DAY180' | 'YEAR' | 'PERMANENT'>('ALL')
  const [codeSort, setCodeSort] = useState<'desc' | 'asc'>('asc')
  const [codePage, setCodePage] = useState(1)
  const [codePageSize, setCodePageSize] = useState(20)
  const [codeTotal, setCodeTotal] = useState(0)

  const [genCount, setGenCount] = useState('20')
  const [genPeriod, setGenPeriod] = useState<'DAY1' | 'DAY180' | 'YEAR' | 'PERMANENT'>('YEAR')
  const [licenseDays, setLicenseDays] = useState<Record<number, string>>({})

  const authed = useMemo(() => !!getToken(), [currentUser])

  const loadAll = async (targetPage?: number) => {
    const pageToLoad = targetPage ?? codePage
    const periodQuery = codePeriodFilter === 'ALL' ? '' : `period=${codePeriodFilter}&`
    const [teacherData, codeData, logData] = await Promise.all([
      request<Teacher[]>(`/teachers?keyword=${encodeURIComponent(debouncedTeacherKeyword)}`),
      request<ActivationCodePage>(`/activation-codes?${used === 'all' ? '' : `used=${used}&`}${periodQuery}keyword=${encodeURIComponent(debouncedCodeKeyword)}&page=${pageToLoad}&pageSize=${codePageSize}&sort=${codeSort}`),
      request<AuditLog[]>('/audit-logs?limit=100'),
    ])
    setTeachers(teacherData)
    setCodes(codeData.list || [])
    setCodeTotal(codeData.total || 0)
    setCodePage(codeData.page || pageToLoad)
    setCodePageSize(codeData.pageSize || codePageSize)
    setLogs(logData)
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCodeKeyword(codeKeyword), 300)
    return () => clearTimeout(timer)
  }, [codeKeyword])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedTeacherKeyword(teacherKeyword), 300)
    return () => clearTimeout(timer)
  }, [teacherKeyword])

  useEffect(() => {
    if (!authed) return
    void loadAll(1)
  }, [authed, used, codePeriodFilter, codeSort, codePageSize, debouncedCodeKeyword, debouncedTeacherKeyword])

  const handleLogin = async () => {
    setError('')
    setLoading(true)
    try {
      const data = await request<LoginResp>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      }, false)
      setToken(data.token)
      setCurrentUser(data.user)
      await loadAll(1)
    } catch (e: any) {
      setError(e?.message || '登录失败')
    } finally {
      setLoading(false)
    }
  }

  const logout = () => {
    setToken('')
    setCurrentUser(null)
    setTeachers([])
    setCodes([])
    setLogs([])
  }

  const updateTeacherStatus = async (teacher: Teacher) => {
    await request(`/teachers/${teacher.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: teacher.status === 1 ? 0 : 1 }),
    })
    await loadAll()
  }

  const extendLicense = async (teacherId: number) => {
    const days = Number(licenseDays[teacherId] || '0')
    if (!Number.isInteger(days) || days <= 0) {
      setError('续期天数必须为正整数')
      return
    }
    await request(`/teachers/${teacherId}/license`, {
      method: 'PATCH',
      body: JSON.stringify({ days }),
    })
    await loadAll()
  }

  const setPermanent = async (teacherId: number) => {
    await request(`/teachers/${teacherId}/license`, {
      method: 'PATCH',
      body: JSON.stringify({ permanent: true }),
    })
    await loadAll()
  }

  const generateCodes = async () => {
    const count = Number(genCount)
    const validDays = genPeriod === 'DAY1'
      ? 1
      : genPeriod === 'DAY180'
        ? 180
        : genPeriod === 'YEAR'
          ? 365
          : null
    if (!Number.isInteger(count) || count <= 0) {
      setError('生成数量必须是正整数')
      return
    }
    await request('/activation-codes/batch-generate', {
      method: 'POST',
      body: JSON.stringify({ count, validDays }),
    })
    await loadAll(1)
  }

  const renderCodeOwner = (code: ActivationCode) => {
    if (!code.usedBy) return '-'
    if (code.usedByUsername) {
      return code.usedByUsername
    }
    return `ID:${code.usedBy}`
  }

  const deleteCode = async (id: number) => {
    await request(`/activation-codes/${id}`, { method: 'DELETE' })
    await loadAll()
  }

  const formatValidDays = (value?: number | null) => {
    if (!value || value <= 0) return '永久'
    if (value === 1) return '1天试用'
    if (value === 180) return '180天'
    if (value === 365) return '一年'
    return `${value}天`
  }

  const exportUnusedCodes = async (period: 'ALL' | 'DAY1' | 'DAY180' | 'YEAR' | 'PERMANENT') => {
    setError('')
    try {
      const token = getToken()
      const res = await fetch(`/api/v1/admin/activation-codes/export.csv?period=${period}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        throw new Error(payload?.message || `导出失败(${res.status})`)
      }

      const blob = await res.blob()
      const disposition = res.headers.get('content-disposition') || ''
      const match = disposition.match(/filename\*=UTF-8''([^;]+)/i)
      const fileName = match?.[1] ? decodeURIComponent(match[1]) : `activation-codes-unused-${period.toLowerCase()}.csv`

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      setError(e?.message || '导出失败')
    }
  }

  if (!authed) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h1>Class Pets 运营后台</h1>
          <p className="muted">独立管理端（仅管理员可登录）</p>
          <input className="input" placeholder="管理员账号" value={username} onChange={e => setUsername(e.target.value)} />
          <input className="input" placeholder="管理员密码" type="password" value={password} onChange={e => setPassword(e.target.value)} />
          {error && <div className="error">{error}</div>}
          <button className="btn primary" onClick={() => void handleLogin()} disabled={loading}>{loading ? '登录中...' : '登录'}</button>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h2>Class Pets 运营后台</h2>
          <div className="muted">当前管理员：{currentUser?.nickname || currentUser?.username}</div>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => void loadAll()}>刷新</button>
          <button className="btn" onClick={logout}>退出</button>
        </div>
      </header>

      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}

      <section className="panel">
        <h3>激活码管理</h3>
        <div className="row">
          <input className="input" value={genCount} onChange={e => setGenCount(e.target.value)} placeholder="数量" />
          <select className="input" value={genPeriod} onChange={e => setGenPeriod(e.target.value as 'DAY1' | 'DAY180' | 'YEAR' | 'PERMANENT')}>
            <option value="DAY1">1天试用</option>
            <option value="DAY180">180天</option>
            <option value="YEAR">一年(365天)</option>
            <option value="PERMANENT">永久</option>
          </select>
          <button className="btn primary" onClick={() => void generateCodes()}>批量生成</button>
          <button className="btn" onClick={() => void exportUnusedCodes('DAY1')}>导出未使用(1天)</button>
          <button className="btn" onClick={() => void exportUnusedCodes('DAY180')}>导出未使用(180天)</button>
          <button className="btn" onClick={() => void exportUnusedCodes('YEAR')}>导出未使用(一年)</button>
          <button className="btn" onClick={() => void exportUnusedCodes('PERMANENT')}>导出未使用(永久)</button>
          <button className="btn" onClick={() => void exportUnusedCodes('ALL')}>导出未使用(全部)</button>
        </div>
        <div className="muted" style={{ marginTop: 6 }}>
          新激活码固定格式：`CP-XXXX-XXXX-XXXX`（系统自动去重）
        </div>
        <div className="row">
          <input className="input" value={codeKeyword} onChange={e => setCodeKeyword(e.target.value)} placeholder="搜索激活码" />
          <select className="input" value={used} onChange={e => setUsed(e.target.value as 'all' | '0' | '1')}>
            <option value="all">全部</option>
            <option value="0">未使用</option>
            <option value="1">已使用</option>
          </select>
          <select className="input" value={codePeriodFilter} onChange={e => setCodePeriodFilter(e.target.value as 'ALL' | 'DAY1' | 'DAY180' | 'YEAR' | 'PERMANENT')}>
            <option value="ALL">全部有效期</option>
            <option value="DAY1">1天试用</option>
            <option value="DAY180">180天</option>
            <option value="YEAR">一年</option>
            <option value="PERMANENT">永久</option>
          </select>
          <select className="input" value={codeSort} onChange={e => setCodeSort(e.target.value as 'desc' | 'asc')}>
            <option value="desc">倒序（新到旧）</option>
            <option value="asc">正序（旧到新）</option>
          </select>
          <select className="input" value={String(codePageSize)} onChange={e => setCodePageSize(Number(e.target.value))}>
            <option value="10">10条/页</option>
            <option value="20">20条/页</option>
            <option value="50">50条/页</option>
          </select>
          <button className="btn" onClick={() => void loadAll(1)}>立即刷新</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>激活码</th><th>状态</th><th>有效期</th><th>使用者</th><th>创建时间</th><th>操作</th></tr></thead>
            <tbody>
              {codes.map(code => (
                <tr key={code.id}>
                  <td>{code.id}</td>
                  <td className="mono">{code.code}</td>
                  <td>{code.used === 1 ? '已使用' : '未使用'}</td>
                  <td>{formatValidDays(code.validDays)}</td>
                  <td>{renderCodeOwner(code)}</td>
                  <td>{formatDate(code.createdAt)}</td>
                  <td>{code.used === 0 ? <button className="btn danger" onClick={() => void deleteCode(code.id)}>删除</button> : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
          <div className="muted">共 {codeTotal} 条</div>
          <div className="row">
            <button className="btn" disabled={codePage <= 1} onClick={() => void loadAll(codePage - 1)}>上一页</button>
            <span className="muted">第 {codePage} / {Math.max(1, Math.ceil(codeTotal / codePageSize))} 页</span>
            <button
              className="btn"
              disabled={codePage >= Math.max(1, Math.ceil(codeTotal / codePageSize))}
              onClick={() => void loadAll(codePage + 1)}
            >
              下一页
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <h3>教师账号监管</h3>
        <div className="row">
          <input className="input" value={teacherKeyword} onChange={e => setTeacherKeyword(e.target.value)} placeholder="搜索账号/昵称" />
          <button className="btn" onClick={() => void loadAll()}>立即刷新</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>ID</th><th>账号</th><th>昵称</th><th>状态</th><th>有效期</th><th>最后登录</th><th>操作</th></tr></thead>
            <tbody>
              {teachers.map(t => (
                <tr key={t.id}>
                  <td>{t.id}</td>
                  <td>{t.username}</td>
                  <td>{t.nickname || '-'}</td>
                  <td>{t.status === 1 ? '启用' : '禁用'}</td>
                  <td>{t.licenseExpiresAt ? formatDate(t.licenseExpiresAt) : '长期'}</td>
                  <td>{formatDate(t.lastLoginAt)}</td>
                  <td>
                    <div className="row">
                      <button className="btn" onClick={() => void updateTeacherStatus(t)}>{t.status === 1 ? '禁用' : '启用'}</button>
                      <input className="input mini" value={licenseDays[t.id] || ''} onChange={e => setLicenseDays(prev => ({ ...prev, [t.id]: e.target.value }))} placeholder="天数" />
                      <button className="btn" onClick={() => void extendLicense(t.id)}>续期</button>
                      <button className="btn" onClick={() => void setPermanent(t.id)}>长期</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h3>操作审计日志（最近100条）</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>目标</th><th>详情</th></tr></thead>
            <tbody>
              {logs.map(log => (
                <tr key={log.id}>
                  <td>{formatDate(log.createdAt)}</td>
                  <td>{log.operatorUsername || '-'}</td>
                  <td>{log.action}</td>
                  <td>{log.targetType}:{log.targetId}</td>
                  <td className="mono">{log.detailJson}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
