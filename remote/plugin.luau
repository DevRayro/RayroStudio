-- This local toolbar lives only in the temporary sandbox. One button per
-- verified file, one explicitly selected accessory per official dialog.
if game.PlaceId ~= 0 or game:GetService("RunService"):IsRunning() then return end
%%SELECT%%
local toolbar = plugin:CreateToolbar("Rayro")
local prepared = %%PREPARED%%
local widget = nil
local refresh = nil
local choosing = false
local sending = false
local lastNumber, lastTime = 0, -math.huge
local following = false
local function privateWorkspace()
    return game.PlaceId == 0 and not game:GetService("RunService"):IsRunning()
end

local function which()
    local selection = selected:Get()
    if #selection ~= 1 or selection[1].Parent ~= workspace then return nil end
    for index,row in rows do
        if valid(selection[1],row) then return index,selection[1] end
    end
    return nil
end

local function choose(index)
    if sending or choosing or not rows[index] or not privateWorkspace() then return end
    choosing = true
    local ok = pcall(function()
        local mask = resolve(rows[index])
        mask.Parent = workspace
        focus(mask)
    end)
    choosing = false
    if widget then widget.Enabled = true end
    if refresh then refresh(not ok and "Try again or insert the file from Documents." or nil) end
    return ok
end

local function submit(expected, shown)
    if not prepared or sending or choosing or not privateWorkspace() then return end
    local number, mask = which()
    if not number or expected ~= number or shown ~= mask then
        if refresh then refresh("Selection changed. Check the mask.") end
        return
    end
    if number == lastNumber and os.clock() - lastTime < 1.5 then return end
    sending = true
    lastNumber, lastTime = number, os.clock()
    -- This only opens the official dialog. There is no fee or publishing API.
    local ok = pcall(function() plugin:SaveSelectedToRoblox() end)
    sending = false
    if not ok and refresh then refresh("Right-click the mask and choose Save to Roblox.") end
    return ok
end

-- Keep these independent. The toolbar also works if a widget API is unavailable.
for index, row in rows do
    local number = tostring(index)
    local caption = #rows == 1 and "Rayro" or "Mask " .. number
    local button = toolbar:CreateButton("RayroSelect" .. number, "Select mask " .. number, "", caption)
    button.Click:Connect(function() following=false choose(index) end)
end
if %%PREPARED%% then
    local sendButton = toolbar:CreateButton("RayroSave", "Open the Roblox upload dialog", "", "Upload")
    sendButton.Click:Connect(function() following=false submit(which()) end)
end

local function panel()
%%PANEL%%
end
local ok = pcall(panel)
if not ok then
    refresh = nil
    if widget then widget.Enabled = false end
    widget = nil
end
