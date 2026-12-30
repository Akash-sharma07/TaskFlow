
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { NotificationProvider } from "./context/NotificationContext.jsx";
import { TodosProvider } from "./context/TodosContext.jsx";
import { ThemeProvider } from "./context/ThemeContext";
import { FocusProvider } from "./context/FocusContext.jsx";

import "./index.css";
import "./styles/surfaces.css";

createRoot(document.getElementById("root")).render(
    <StrictMode>
        <ThemeProvider>
            <AuthProvider>
                <NotificationProvider>
                    <TodosProvider>
                        <FocusProvider>
                            <App />
                        </FocusProvider>
                    </TodosProvider>
                </NotificationProvider>
            </AuthProvider>
        </ThemeProvider>
    </StrictMode>
);
