-- This local toolbar lives only in the temporary sandbox. One button per
-- verified file, one explicitly selected accessory per official dialog.
if game.PlaceId ~= 0 or game:GetService("RunService"):IsRunning() then return end
%%SELECT%%
local toolbar = plugin:CreateToolbar("Rayro")
for index, row in rows do
    local number = tostring(index)
    local caption = #rows == 1 and "Rayro" or "Masque " .. number
    local button = toolbar:CreateButton("RayroSelect" .. number, "Sélectionner le masque " .. number, "", caption)
    button.Click:Connect(function()
        local mask = resolve(row)
        mask.Parent = workspace
        focus(mask)
    end)
end
if %%PREPARED%% then
    local sendButton = toolbar:CreateButton("RayroSave", "Ouvrir la fenêtre officielle de Roblox", "", "Envoi")
    sendButton.Click:Connect(function()
        local selection = selected:Get()
        if #selection ~= 1 or selection[1].Parent ~= workspace then return end
        for _, row in rows do
            if valid(selection[1], row) then
                -- Only opens the official dialog. The creator selects the group and confirms any fee.
                plugin:SaveSelectedToRoblox()
                return
            end
        end
    end)
end
