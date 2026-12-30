import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from "react";

const ThemeContext = createContext(null);

const getStoredTheme = () => {
    try {
        const savedTheme = localStorage.getItem("taskflow-theme");

        if (["light", "dark", "system"].includes(savedTheme)) {
            return savedTheme;
        }
    } catch (error) {
        console.warn("Unable to read saved theme:", error);
    }

    return "light";
};

const getSystemTheme = () => {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
};

export function ThemeProvider({ children }) {
    const [theme, setThemeState] = useState(getStoredTheme);

    const [resolvedTheme, setResolvedTheme] = useState(() =>
        theme === "system" ? getSystemTheme() : theme
    );

    // Only allow valid theme options.
    const setTheme = useCallback((newTheme) => {
        if (["light", "dark", "system"].includes(newTheme)) {
            setThemeState(newTheme);
        }
    }, []);

    useEffect(() => {
        const mediaQuery = window.matchMedia?.(
            "(prefers-color-scheme: dark)"
        );

        const applyTheme = () => {
            const activeTheme =
                theme === "system"
                    ? (mediaQuery?.matches ? "dark" : "light")
                    : theme;

            document.documentElement.setAttribute(
                "data-theme",
                activeTheme
            );

            document.documentElement.style.colorScheme = activeTheme;

            setResolvedTheme(activeTheme);
        };

        // Remember the user's preference.
        try {
            localStorage.setItem("taskflow-theme", theme);
        } catch (error) {
            console.warn("Unable to save theme:", error);
        }

        applyTheme();

        // Listen for operating system theme changes.
        if (theme === "system" && mediaQuery) {
            mediaQuery.addEventListener("change", applyTheme);
        }

        return () => {
            if (theme === "system" && mediaQuery) {
                mediaQuery.removeEventListener("change", applyTheme);
            }
        };
    }, [theme]);

    const contextValue = useMemo(
        () => ({
            theme,
            setTheme,
            resolvedTheme,
        }),
        [theme, setTheme, resolvedTheme]
    );

    return (
        <ThemeContext.Provider value={contextValue}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);

    if (!context) {
        throw new Error(
            "useTheme must be used inside ThemeProvider"
        );
    }

    return context;
}
