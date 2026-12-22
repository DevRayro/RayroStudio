-- Installed only in a short-lived Windows sandbox. Never in the user's Studio.
if game.PlaceId ~= 0 or game:GetService("RunService"):IsRunning() then return end
local function insertFace()
%%SELECT%%
    return mask
end
local selected = game:GetService("Selection")
local function getFace()
    for _, item in workspace:GetChildren() do
        if not item:IsA("Accessory") or item.AccessoryType ~= Enum.AccessoryType.Face then continue end
        local handle = item:FindFirstChild("Handle")
        local mesh = handle and handle:FindFirstChild("Mesh")
        if mesh and mesh:IsA("SpecialMesh") and mesh.MeshId:match("%d+") == "%%MESH%%"
                and mesh.TextureId:match("%d+") == "%%IMAGE%%" then
            selected:Set({item})
            return item
        end
    end
    return insertFace()
end
local toolbar = plugin:CreateToolbar("Rayro")
local selectButton = toolbar:CreateButton("RayroSelect", "Sélectionner le masque", "", "Rayro")
local sendButton = toolbar:CreateButton("RayroSave", "Ouvrir la fenêtre officielle de Roblox", "", "Envoi")
selectButton.Click:Connect(getFace)
sendButton.Click:Connect(function()
    local mask = getFace()
    if mask and mask.Parent == workspace and selected:Get()[1] == mask then
        -- Opens the dialog only. The creator selects the group and confirms any fee.
        plugin:SaveSelectedToRoblox()
    end
end)
