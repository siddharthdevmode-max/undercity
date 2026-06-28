import { useState, useEffect } from "react";
import { useAuth } from "../hooks/useAuth";
import Shell from "../components/Shell";
import { Link } from "react-router-dom";
import Icon from "../components/ui/Icon";
import { announcementsAPI, type Announcement } from "../services/announcements";
import "../styles/Home.css";

export default function Home() {
  const { user } = useAuth();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const data = await announcementsAPI.getActive();
        setAnnouncements(
          data.announcements.filter(
            (a) => a.priority === "high" || a.priority === "critical",
          ),
        );
      } catch {
        /* ignore */
      }
    };
    void load();
  }, []);

  const isInJail = user?.jailUntil
    ? new Date(user.jailUntil) > new Date()
    : false;
  const isInFederalJail = user?.federalJailUntil
    ? new Date(user.federalJailUntil) > new Date()
    : false;

  const lifePercent = Math.round(
    ((user?.life ?? 0) / (user?.maxLife ?? 100)) * 100,
  );
  const nervePercent = Math.round(
    ((user?.nerve ?? 0) / (user?.maxNerve ?? 30)) * 100,
  );

  type StatusCls = "status-federal" | "status-jail" | "status-free";
  const statusLabel: { text: string; cls: StatusCls; icon: string } =
    isInFederalJail
      ? { text: "FEDERAL LOCKUP", cls: "status-federal", icon: "federal-jail" }
      : isInJail
        ? { text: "IN JAIL", cls: "status-jail", icon: "jail" }
        : { text: "FREE", cls: "status-free", icon: "check" };

  const actions = [
    {
      path: "/crimes",
      icon: "crime",
      label: "CRIMES",
      sub: "Earn & level up",
      live: true,
    },
    {
      path: "/gym",
      icon: "gym",
      label: "GYM",
      sub: "Train your stats",
      live: false,
    },
    {
      path: "/city",
      icon: "city",
      label: "CITY",
      sub: "Explore & hustle",
      live: false,
    },
    {
      path: "/job",
      icon: "job",
      label: "JOB",
      sub: "Earn steady income",
      live: false,
    },
    {
      path: "/properties",
      icon: "properties",
      label: "PROPERTIES",
      sub: "Own the city",
      live: false,
    },
    {
      path: "/missions",
      icon: "missions",
      label: "MISSIONS",
      sub: "Take contracts",
      live: false,
    },
  ];

  return (
    <Shell>
      {announcements.length > 0 && (
        <div className="hq-announcements">
          {announcements.map((a) => (
            <div
              key={a.id}
              className={`hq-announcement hq-announcement-${a.priority}`}
            >
              <Icon
                name={a.priority === "critical" ? "alert" : "info"}
                size={14}
                className="icon-accent"
              />
              <div className="hq-announcement-content">
                <strong>{a.title}</strong>
                {a.body && <p>{a.body}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="hq-hero">
        <div className="hq-hero-left">
          <span className="hq-eyebrow">CRIMINAL HQ</span>
          <h1 className="hq-title">
            WELCOME BACK,{" "}
            <span className="hq-name">{user?.username?.toUpperCase()}</span>
          </h1>
          <span className={`hq-status-chip ${statusLabel.cls}`}>
            <Icon name={statusLabel.icon} size={13} />
            {statusLabel.text}
          </span>
        </div>
        <div className="hq-hero-right">
          <Link to="/crimes" className="hq-primary-cta">
            <Icon name="crime" size={18} />
            COMMIT CRIME <span className="arrow">→</span>
          </Link>
        </div>
      </div>

      <div className="hq-resource-strip">
        <div className="resource-card">
          <span className="resource-label">
            <Icon name="money" size={13} className="icon-accent" /> MONEY
          </span>
          <span className="resource-value">
            ${(user?.money ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="resource-card">
          <span className="resource-label">
            <Icon name="credits" size={13} className="icon-accent" /> CREDITS
          </span>
          <span className="resource-value">
            {(user?.credits ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="resource-card">
          <span className="resource-label">
            <Icon name="level" size={13} className="icon-accent" /> LEVEL
          </span>
          <span className="resource-value">{user?.level ?? 1}</span>
        </div>
        <div className="resource-card resource-bar-card">
          <div className="resource-bar-header">
            <span className="resource-label">
              <Icon name="life" size={13} className="icon-error" /> LIFE
            </span>
            <span className="resource-fraction">
              {user?.life ?? 0} / {user?.maxLife ?? 100}
            </span>
          </div>
          <div className="resource-bar-track">
            <div
              className="resource-bar-fill fill-life"
              style={{ width: `${lifePercent}%` }}
            />
          </div>
        </div>
        <div className="resource-card resource-bar-card">
          <div className="resource-bar-header">
            <span className="resource-label">
              <Icon name="nerve" size={13} className="icon-accent" /> NERVE
            </span>
            <span className="resource-fraction">
              {user?.nerve ?? 0} / {user?.maxNerve ?? 30}
            </span>
          </div>
          <div className="resource-bar-track">
            <div
              className="resource-bar-fill fill-nerve"
              style={{ width: `${nervePercent}%` }}
            />
          </div>
        </div>
      </div>

      <div className="hq-main-grid">
        <div className="hq-panel">
          <div className="hq-panel-header">
            <span className="hq-panel-accent" />
            <h3 className="hq-panel-title">EMPIRE STATUS</h3>
          </div>
          <div className="hq-stat-rows">
            <div className="hq-stat-row">
              <span className="hq-stat-label">Level</span>
              <span className="hq-stat-value accent">{user?.level ?? 1}</span>
            </div>
            <div className="hq-stat-row">
              <span className="hq-stat-label">Money</span>
              <span className="hq-stat-value">
                ${(user?.money ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="hq-stat-row">
              <span className="hq-stat-label">Credits</span>
              <span className="hq-stat-value">
                {(user?.credits ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="hq-stat-row">
              <span className="hq-stat-label">Last Crime</span>
              <span className="hq-stat-value">
                {user?.lastCrimeAt
                  ? new Date(user.lastCrimeAt).toLocaleTimeString()
                  : "Never"}
              </span>
            </div>
            {isInJail && user?.jailUntil && (
              <div className="hq-stat-row">
                <span className="hq-stat-label">Released</span>
                <span className="hq-stat-value danger">
                  {new Date(user.jailUntil).toLocaleTimeString()}
                </span>
              </div>
            )}
            {isInFederalJail && user?.federalJailUntil && (
              <div className="hq-stat-row">
                <span className="hq-stat-label">Fed Release</span>
                <span className="hq-stat-value danger">
                  {new Date(user.federalJailUntil).toLocaleTimeString()}
                </span>
              </div>
            )}
          </div>
          <div className="hq-intel">
            <span className="hq-intel-label">
              <Icon name="news-crime" size={12} className="icon-accent" />{" "}
              STREET INTEL
            </span>
            <p className="hq-intel-body">
              {isInFederalJail
                ? "The feds have you locked down. Sit tight — your crew is waiting."
                : isInJail
                  ? "You're locked up. Use the time to plan your next move."
                  : "The city is yours tonight. Every street is an opportunity."}
            </p>
          </div>
        </div>

        <div className="hq-panel">
          <div className="hq-panel-header">
            <span className="hq-panel-accent" />
            <h3 className="hq-panel-title">OPERATIONS</h3>
          </div>
          <div className="hq-action-grid">
            {actions.map((a) => (
              <Link
                key={a.path}
                to={a.path}
                className={`hq-action-card ${!a.live ? "hq-action-locked" : ""}`}
              >
                <span className="hq-action-icon">
                  <Icon name={a.icon} size={28} />
                </span>
                <span className="hq-action-label">{a.label}</span>
                <span className="hq-action-sub">{a.sub}</span>
                {!a.live && <span className="hq-action-soon">SOON</span>}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </Shell>
  );
}
