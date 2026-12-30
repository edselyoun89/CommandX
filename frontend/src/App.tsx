import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { Loading } from './ui'
import Layout from './components/Layout'
const Home = lazy(() => import('./pages/Home'))
const Login = lazy(() => import('./pages/Login'))
const Profile = lazy(() => import('./pages/Profile'))
const Security = lazy(() => import('./pages/Security'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const ServerDetail = lazy(() => import('./pages/ServerDetail'))
const CreateServer = lazy(() => import('./pages/CreateServer'))
const Admin = lazy(() => import('./pages/Admin'))
const Subscriptions = lazy(() => import('./pages/Subscriptions'))
const Transactions = lazy(() => import('./pages/Transactions'))
const Billing = lazy(() => import('./pages/Billing'))
const Cloud = lazy(() => import('./pages/Cloud'))
const Deposit = lazy(() => import('./pages/Deposit'))
export default function App() {
  const { token, isLoading } = useAuth()
  if (isLoading) return <Loading />
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={token ? <Navigate to="/profile" replace /> : <Login />} />
        <Route path="/register" element={token ? <Navigate to="/profile" replace /> : <Login register />} />
        <Route element={token ? <Layout /> : <Navigate to="/login" replace />}>
          <Route path="/billing" element={<Billing />} />
          <Route path="/billing/vps" element={<Billing cloud />} />
          <Route path="/cloud" element={<Cloud />} />
          <Route path="/cloud/:id" element={<Cloud />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/security" element={<Security />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/deposit" element={<Deposit />} />
          <Route path="/subscriptions" element={<Subscriptions />} />
          <Route path="/servers" element={<Dashboard />} />
          <Route path="/servers/create" element={<CreateServer />} />
          <Route path="/servers/:id" element={<ServerDetail />} />
          <Route path="/spaces/:id" element={<ServerDetail serverType="allocated" />} />
          <Route path="/spaces" element={<Dashboard mode="spaces" />} />
          <Route path="/overview" element={<Dashboard mode="overview" />} />
          <Route path="/monitoring" element={<Dashboard mode="metrics" />} />
          <Route path="/activity" element={<Dashboard mode="activity" />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
