import { lazy } from "react";
import { Route, Routes } from "react-router-dom";

import AdminRoute from "../components/AdminRoute";
import ProtectedRoute from "../components/ProtectedRoute";

import Landing from "../pages/Landing";
import Login from "../pages/Login";
import Register from "../pages/Register";

const Legal = lazy(() => import("../pages/Legal"));
const Home = lazy(() => import("../pages/Home"));
const Crimes = lazy(() => import("../pages/Crimes"));
const Bank = lazy(() => import("../pages/Bank"));
const Admin = lazy(() => import("../pages/Admin"));
const City = lazy(() => import("../pages/City"));
const Gym = lazy(() => import("../pages/Gym"));
const Job = lazy(() => import("../pages/Job"));
const Company = lazy(() => import("../pages/Company"));
const Properties = lazy(() => import("../pages/Properties"));
const Inventory = lazy(() => import("../pages/Inventory"));
const Travel = lazy(() => import("../pages/Travel"));
const Missions = lazy(() => import("../pages/Missions"));
const Casino = lazy(() => import("../pages/Casino"));
const BlackMarket = lazy(() => import("../pages/BlackMarket"));
const Hospital = lazy(() => import("../pages/Hospital"));
const Jail = lazy(() => import("../pages/Jail"));
const FederalJail = lazy(() => import("../pages/FederalJail"));
const Gang = lazy(() => import("../pages/Gang"));
const LinkedGangs = lazy(() => import("../pages/LinkedGangs"));
const GangWars = lazy(() => import("../pages/GangWars"));
const Forum = lazy(() => import("../pages/Forum"));
const Events = lazy(() => import("../pages/Events"));
const Newspaper = lazy(() => import("../pages/Newspaper"));
const Calendar = lazy(() => import("../pages/Calendar"));
const Onboarding = lazy(() => import("../pages/Onboarding"));
const Settings = lazy(() => import("../pages/Settings"));
const Profile = lazy(() => import("../pages/Profile"));
const Leaderboard = lazy(() => import("../pages/Leaderboard"));
const Attack = lazy(() => import("../pages/Attack"));
const Referral = lazy(() => import("../pages/Referral"));
const StockMarket = lazy(() => import("../pages/StockMarket"));
const Church = lazy(() => import("../pages/Church"));
const PublicRecords = lazy(() => import("../pages/PublicRecords"));
const About = lazy(() => import("../pages/About"));
const Contributor = lazy(() => import("../pages/Contributor"));
const BlackCard = lazy(() => import("../pages/BlackCard"));
const ForumThread = lazy(() => import("../pages/ForumThread"));
const Messages = lazy(() => import("../pages/Messages"));
const Upgrade = lazy(() => import("../pages/Upgrade"));
const Notifications = lazy(() => import("../pages/Notifications"));
const Headhunt = lazy(() => import("../pages/Headhunt"));
const NotFound = lazy(() => import("../pages/NotFound"));
const DevOnboardingPreview = lazy(
  () => import("../pages/DevOnboardingPreview"),
);

function Protected(element: React.ReactNode) {
  return <ProtectedRoute>{element}</ProtectedRoute>;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/legal/:page" element={<Legal />} />
      <Route path="/about" element={<About />} />
      <Route path="/contributor" element={<Contributor />} />
      <Route path="/black-card" element={<BlackCard />} />

      <Route path="/home" element={Protected(<Home />)} />
      <Route path="/bank" element={Protected(<Bank />)} />
      <Route path="/crimes" element={Protected(<Crimes />)} />
      <Route path="/gym" element={Protected(<Gym />)} />
      <Route path="/inventory" element={Protected(<Inventory />)} />
      <Route path="/city" element={Protected(<City />)} />
      <Route path="/job" element={Protected(<Job />)} />
      <Route path="/company" element={Protected(<Company />)} />
      <Route path="/properties" element={Protected(<Properties />)} />
      <Route path="/travel" element={Protected(<Travel />)} />
      <Route path="/missions" element={Protected(<Missions />)} />
      <Route path="/profile/:username" element={Protected(<Profile />)} />
      <Route path="/leaderboard" element={Protected(<Leaderboard />)} />
      <Route path="/casino" element={Protected(<Casino />)} />
      <Route path="/black-market" element={Protected(<BlackMarket />)} />
      <Route path="/hospital" element={Protected(<Hospital />)} />
      <Route path="/jail" element={Protected(<Jail />)} />
      <Route path="/federal-jail" element={Protected(<FederalJail />)} />
      <Route path="/attack" element={Protected(<Attack />)} />
      <Route path="/gang" element={Protected(<Gang />)} />
      <Route path="/linked-gangs" element={Protected(<LinkedGangs />)} />
      <Route path="/gang-wars" element={Protected(<GangWars />)} />
      <Route path="/forum" element={Protected(<Forum />)} />
      <Route path="/forum/thread/:id" element={Protected(<ForumThread />)} />
      <Route path="/events" element={Protected(<Events />)} />
      <Route path="/newspaper" element={Protected(<Newspaper />)} />
      <Route path="/calendar" element={Protected(<Calendar />)} />
      <Route path="/messages" element={Protected(<Messages />)} />
      <Route path="/referral" element={Protected(<Referral />)} />
      <Route path="/stock-market" element={Protected(<StockMarket />)} />
      <Route path="/church" element={Protected(<Church />)} />
      <Route path="/public-records" element={Protected(<PublicRecords />)} />
      <Route path="/settings" element={Protected(<Settings />)} />
      <Route path="/upgrade" element={Protected(<Upgrade />)} />
      <Route path="/onboarding" element={Protected(<Onboarding />)} />
      <Route path="/notifications" element={Protected(<Notifications />)} />
      <Route path="/headhunt" element={Protected(<Headhunt />)} />

      {import.meta.env.DEV && (
        <Route path="/dev/onboarding" element={<DevOnboardingPreview />} />
      )}

      <Route
        path="/admin"
        element={
          <AdminRoute>
            <Admin />
          </AdminRoute>
        }
      />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
