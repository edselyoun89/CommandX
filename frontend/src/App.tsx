import { lazy, Suspense, useState } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { Loading } from './ui'
import Layout from './components/Layout'
const PublicLayout = lazy(() => import('./pages/Home'))
const Login = lazy(() => import('./pages/Login'))
const Profile = lazy(() => import('./pages/Profile'))
const Security = lazy(() => import('./pages/Security'))
const RecoveryCodes = lazy(() =>
  import('./pages/Security').then(({ RecoveryCodes }) => ({
    default: RecoveryCodes,
  })),
)
const Overview = lazy(() => import('./pages/Overview'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const ServerDetail = lazy(() => import('./pages/ServerDetail'))
const CreateServer = lazy(() => import('./pages/CreateServer'))
const Admin = lazy(() => import('./pages/Admin'))
const Transactions = lazy(() => import('./pages/Transactions'))
const Billing = lazy(() => import('./pages/Billing'))
export default function App() {
  const location = useLocation()
  const { token, isLoading } = useAuth()
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>()
  if (isLoading) return <Loading />
  // All sessions have ended. Unmount the workspace and its background requests.
  if (recoveryCodes)
    return (
      <Suspense fallback={<Loading />}>
        <RecoveryCodes codes={recoveryCodes} clearCodes={setRecoveryCodes} />
      </Suspense>
    )
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<PublicLayout />}>
          <Route path="login" element={token ? <Navigate to="/profile" replace /> : <Login key="login" />} />
          <Route
            path="register"
            element={token ? <Navigate to="/profile" replace /> : <Login key="register" register />}
          />
          <Route path="verify-email" element={<Login key="verify-email" />} />
        </Route>
        <Route
          element={
            token ? (
              <Layout />
            ) : (
              <Navigate
                to={'/login?next=' + encodeURIComponent(location.pathname + location.search)}
                replace
              />
            )
          }
        >
          <Route path="/billing" element={<Billing />} />
          <Route path="/billing/vps" element={<Billing page="cloud" />} />
          <Route path="/cloud" element={<Billing page="cloud" />} />
          <Route path="/cloud/:id" element={<Billing page="cloud" />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/security" element={<Security onRecoveryCodes={setRecoveryCodes} />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/deposit" element={<Billing page="balance" />} />
          <Route path="/subscriptions" element={<Billing page="subscription" />} />
          <Route path="/payments" element={<Billing page="payments" />} />
          <Route path="/balance" element={<Navigate to="/deposit" replace />} />
          <Route path="/tariffs" element={<Navigate to="/billing" replace />} />
          <Route path="/servers" element={<Dashboard />} />
          <Route path="/servers/create" element={<CreateServer />} />
          <Route path="/servers/:id" element={<ServerDetail />} />
          <Route path="/spaces/:id" element={<ServerDetail serverType="allocated" />} />
          <Route path="/spaces" element={<Dashboard mode="spaces" />} />
          <Route path="/overview" element={<Overview />} />
          <Route path="/monitoring" element={<Dashboard mode="metrics" />} />
          <Route path="/activity" element={<Dashboard mode="activity" />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
