import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import { useDispatch, useSelector } from "react-redux";
import type { Mode, Profile } from "./types";

const session = createSlice({
  name: "session",
  initialState: {
    mode: "loading" as Mode,
    profile: null as Profile | null,
    shopId: "",
    mobileOpen: false,
  },
  reducers: {
    setSession(
      state,
      action: PayloadAction<{ mode: Mode; profile: Profile | null }>,
    ) {
      state.mode = action.payload.mode;
      state.profile = action.payload.profile;
    },
    selectShop(state, action: PayloadAction<string>) {
      state.shopId = action.payload;
    },
    toggleMenu(state, action: PayloadAction<boolean>) {
      state.mobileOpen = action.payload;
    },
  },
});
export const { setSession, selectShop, toggleMenu } = session.actions;
export const makeStore = () =>
  configureStore({ reducer: { session: session.reducer } });
export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export const useAppDispatch = useDispatch.withTypes<AppStore["dispatch"]>();
export const useAppSelector = useSelector.withTypes<RootState>();
