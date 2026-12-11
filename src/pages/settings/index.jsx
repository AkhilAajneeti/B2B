import React, { useState } from "react";
import { motion } from "framer-motion";

import TricolorBurst from "../../components/TricolorBurst";
import Icon from "../../components/AppIcon";
import CompanyTab from "./components/CompanyTab";
import TeamsTab from "./components/TeamsTab";
import PipelineTab from "./components/PipelineTab";
import UserTab from "./components/UserTab";
import ChangePassword from "../profile/components/changePassword";

const Settings = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("user");
  const [isLoading, setIsLoading] = useState(true);
  const handleSidebarToggle = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  const handleSidebarClose = () => {
    setIsSidebarOpen(false);
  };

  const tabs = [
    {
      id: "user",
      label: "Users & Roles",
      icon: "Users",
      description: "Manage users and permissions",
    },
    {
      id: "team",
      label: "Teams & Roles",
      icon: "Users",
      description: "Create and manage custom fields",
    },
    // The signed-in user's OWN password — same form as Profile → Password.
    {
      id: "password",
      label: "Change Password",
      icon: "Lock",
      description: "Change the password you sign in with",
    },
  ];

  const renderTabContent = () => {
    switch (activeTab) {
      // case "company":
        // return <CompanyTab />;
      case "user":
        return <UserTab />;
      case "team":
        return <TeamsTab />;
      case "password":
        return <ChangePassword />;
      case "pipeline":
        return <PipelineTab />;
      default:
        return <CompanyTab />;
    }
  };

  return (
    <div className="min-h-screen bg-background relative">
      <TricolorBurst />
      
      
      <main className="lg:ml-64 pt-16">
        <div className="p-4 lg:p-8">
          {/* Page Header */}
          <div className="mb-8">
            <div className="flex items-center space-x-4 mb-2">
              <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                <Icon name="Settings" size={24} className="text-primary" />
              </div>
              <div>
                <h1 className="text-2xl lg:text-3xl font-bold heading-gradient">
                  Settings
                </h1>
                <p className="text-muted-foreground">
                  Configure your CRM system and preferences
                </p>
              </div>
            </div>
          </div>

          {/* Settings Content */}
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            {/* Desktop Tabs */}
            <div className="hidden lg:block border-b border-border">
              <nav className="flex space-x-8 px-6">
                {tabs?.map((tab) => {
                  const active = activeTab === tab?.id;
                  return (
                    <button
                      key={tab?.id}
                      onClick={() => setActiveTab(tab?.id)}
                      className={`group relative flex items-center space-x-2 py-4 px-2 font-medium text-sm transition-colors duration-200 ${
                        active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon name={tab?.icon} size={18} />
                      <span>{tab?.label}</span>
                      {/* Hover preview: a soft pill that grows from the centre. */}
                      {!active && (
                        <span className="pointer-events-none absolute inset-x-1 -bottom-px h-1 origin-center scale-x-0 rounded-t-full bg-primary/30 transition-transform duration-300 ease-out group-hover:scale-x-100" />
                      )}
                      {/* Active pill — thick, rounded-top, slides between tabs. */}
                      {active && (
                        <motion.span
                          layoutId="settings-tab-pill"
                          className="pointer-events-none absolute inset-x-0 -bottom-px h-1 rounded-t-full bg-primary shadow-[0_-2px_8px_-1px_var(--tw-shadow-color)] shadow-primary/50"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Mobile Tab Selector */}
            <div className="lg:hidden border-b border-border p-4">
              <div className="relative">
                <select
                  value={activeTab}
                  onChange={(e) => setActiveTab(e?.target?.value)}
                  className="w-full appearance-none bg-background border border-border rounded-lg px-4 py-3 pr-10 text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                >
                  {tabs?.map((tab) => (
                    <option key={tab?.id} value={tab?.id}>
                      {tab?.label} - {tab?.description}
                    </option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
                  <Icon
                    name="ChevronDown"
                    size={20}
                    className="text-muted-foreground"
                  />
                </div>
              </div>
            </div>

            {/* Tab Content.
                p-2 (0.5rem), not p-6 (1.5rem), below lg: on a phone the
                outer 1.5rem plus each card's own p-4 meant 2.5rem of gutter
                before any content started, and the user cards had barely
                enough room left for an email address. Desktop keeps lg:p-8 —
                there is room there and the breathing space reads as
                deliberate rather than cramped. */}
            <div className="p-2 lg:p-8">
              {/* Tab Description - Desktop Only */}
              <div className="hidden lg:block mb-3">
                <div className="flex items-center space-x-3">
                  {/* <Icon
                    name={
                      tabs?.find((tab) => tab?.id === activeTab)?.icon ||
                      "Settings"
                    }
                    size={20}
                    className="text-primary"
                  /> */}
                  {/* <div>
                    <h2 className="text-lg font-semibold text-card-foreground">
                      {tabs?.find((tab) => tab?.id === activeTab)?.label}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {tabs?.find((tab) => tab?.id === activeTab)?.description}
                    </p>
                  </div> */}
                </div>
              </div>

              {/* Render Active Tab Content */}
              {renderTabContent()}
            </div>
          </div>

          {/* Help Section */}
          <div className="mt-8 bg-muted rounded-xl p-6">
            <div className="flex items-start space-x-4">
              <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                <Icon name="HelpCircle" size={20} className="text-primary" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-card-foreground mb-2">
                  Need Help?
                </h3>
                <p className="text-sm text-muted-foreground mb-4">
                  If you need assistance with any settings, check out our
                  documentation or contact support.
                </p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <button className="inline-flex items-center px-4 py-2 bg-background border border-border rounded-lg text-sm font-medium text-foreground hover:bg-muted transition-smooth">
                    <Icon name="Book" size={16} className="mr-2" />
                    View Documentation
                  </button>
                  <button className="inline-flex items-center px-4 py-2 bg-background border border-border rounded-lg text-sm font-medium text-foreground hover:bg-muted transition-smooth">
                    <Icon name="MessageCircle" size={16} className="mr-2" />
                    Contact Support
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Settings;
