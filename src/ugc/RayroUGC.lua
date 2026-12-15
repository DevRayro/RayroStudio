-- RayroStudio / Plugin local Roblox Studio. À installer dans Plugins.
-- Le bouton de transfert demande uniquement le fichier du code fourni.
-- Crée une Image après confirmation. Aucune soumission Marketplace.
-- Les fichiers .rayro contiennent des données. Ils ne sont jamais exécutés.
if not plugin then return end
local Studio = game:GetService("StudioService")
local Http = game:GetService("HttpService")
local Assets = game:GetService("AssetService")
local History = game:GetService("ChangeHistoryService")
local Selection = game:GetService("Selection")
local Run = game:GetService("RunService")

local function validId(id)
    return type(id) == "string" and string.match(id, "^[1-9]%d*$") and #id <= 16 and tonumber(id) <= 9007199254740991
end

local function unpackJob(raw)
    assert(#raw < 4220000 and string.sub(raw, 1, 7) == "RAYRO1\n", "Ce fichier n'est pas un export RayroStudio.")
    local finish = string.find(raw, "\n", 8, true)
    assert(finish and finish <= 16384, "En-tête RayroStudio invalide.")
    local meta = Http:JSONDecode(string.sub(raw, 8, finish - 1))
    assert(type(meta.name) == "string" and #meta.name > 0 and #meta.name <= 200 and not meta.name:find("%c"), "Nom invalide.")
    assert(type(meta.description) == "string" and #meta.description <= 4000, "Description invalide.")
    assert(validId(meta.groupId), "Groupe invalide.")
    assert(type(meta.scheduledAt) == "number" and meta.scheduledAt >= 0 and meta.scheduledAt <= 253402300799999, "Date invalide.")
    assert(meta.price == nil or (type(meta.price) == "number" and meta.price >= 1 and meta.price < 1000000000), "Prix invalide.")
    if validId(meta.textureId) then
        assert(#raw == finish, "Données inattendues après l'ID Image.")
        return meta
    end
    assert(meta.textureId == "", "ID Image incorrect.")
    local w, h = meta.width, meta.height
    assert(w % 1 == 0 and h % 1 == 0 and w >= 1 and h >= 1 and w <= 1024 and h <= 1024 and #raw - finish == w*h*4, "Pixels invalides.")
    local size = Vector2.new(w,h)
    local image = assert(Assets:CreateEditableImage({Size = size}), "Impossible de créer une EditableImage.")
    image:WritePixelsBuffer(Vector2.zero, size, buffer.fromstring(string.sub(raw, finish + 1)))
    return meta, image
end

local function receiveJob(rawCode)
    local compact = rawCode:lower():gsub("[%s%-]", "")
    local prefix, code = compact:sub(1,1), compact:sub(2)
    assert((prefix == "r" or prefix == "l") and #code == 32 and code:match("^[0-9a-f]+$"), "Colle le Code Studio complet.")
    local base = prefix == "l" and "http://127.0.0.1:4173" or "https://studio.rayro.moe"
    local ok, response = pcall(function()
        return Http:RequestAsync({
            Url = base .. "/api/ugc/receive",
            Method = "GET",
            Headers = {["X-Rayro-Code"] = code, ["Cache-Control"] = "no-store"}
        })
    end)
    assert(ok, "Accès au studio refusé ou indisponible. Utilise le fichier .rayro si besoin.")
    if response.StatusCode == 429 then error("Réessaie dans une minute.") end
    assert(response.Success, "Code indisponible. Réessaie dans quelques secondes ou génère un nouveau code.")
    return response.Body
end

local function handleOf(item)
    if not item or not item:IsA("Accessory") or not item:IsDescendantOf(workspace) then return nil end
    local parent = item.Parent
    while parent and parent ~= workspace do
        if parent.Name:upper() == "OLD" or parent:FindFirstChildOfClass("Humanoid") then return nil end
        parent = parent.Parent
    end
    local handle = item:FindFirstChild("Handle")
    if handle and handle:IsA("BasePart") then return handle end
end

local function rightmost()
    -- Axe X du Workspace. En cas d'ambiguïté, demander une sélection explicite.
    local candidate, x, tied = nil, -math.huge, false
    for _, item in ipairs(workspace:GetDescendants()) do
        local h = handleOf(item)
        if h then
            if h.Position.X > x + 0.001 then
                candidate, x, tied = item, h.Position.X, false
            elseif math.abs(h.Position.X - x) <= 0.001 then
                tied = true
            end
        end
    end
    assert(candidate and not tied, "Sélectionne le modèle récent hors de OLD dans l’Explorateur.")
    return candidate
end

local function checkTemplate(item)
    local handle = assert(handleOf(item), "Choisis un Accessory dans Workspace, hors de OLD et des personnages.")
    local conf = item:FindFirstChild("ThumbnailConfiguration", true)
    local camera = item:FindFirstChild("ThumbnailCamera", true)
    -- La version installée de l'outil UGC emploie les noms préfixés.
    local value = conf and (conf:FindFirstChild("ThumbnailCameraValue", true) or conf:FindFirstChild("CameraValue", true))
    local target = conf and (conf:FindFirstChild("ThumbnailCameraTarget", true) or conf:FindFirstChild("CameraTarget", true))
    assert(camera or (value and target),
        "Miniature absente ou incomplète. Choisis l'accessoire avec la nouvelle caméra.")
    assert(item.Archivable, "Ce modèle n'est pas duplicable.")
    for _, obj in ipairs(item:GetDescendants()) do
        assert(obj.Archivable and not obj:IsA("LuaSourceContainer"), "Modèle non duplicable ou contenant du code.")
        assert(not obj:IsA("BasePart") or obj == handle, "Ce modèle a plusieurs pièces. Sélectionne un masque rigide.")
        assert(not obj:IsA("JointInstance") and not obj:IsA("WeldConstraint"), "Utilise un accessoire indépendant, sans soudure à un rig.")
    end
    return handle
end

local function setTexture(copy, id)
    local uri = "rbxassetid://" .. id
    local h = copy:FindFirstChild("Handle")
    local surface = h:FindFirstChildOfClass("SurfaceAppearance")
    local mesh = h:FindFirstChildOfClass("SpecialMesh")
    if surface then
        surface.ColorMap = uri
    elseif h:IsA("MeshPart") then
        h.TextureID = uri
    elseif mesh then
        mesh.TextureId = uri
    else
        error("Le Handle doit être un MeshPart ou comporter un SpecialMesh.")
    end
end

local function createCopy(template, meta, image, report)
    assert(Run:IsEdit(), "Passe en mode édition avant de préparer le masque.")
    local h = checkTemplate(template)
    local copy = assert(template:Clone(), "Impossible de cloner le modèle.")
    copy.Name = meta.name
    -- Tester la propriété sur le clone hors Workspace avant l'envoi de l'image.
    setTexture(copy, meta.textureId ~= "" and meta.textureId or "1")
    if meta.textureId == "" then
        assert(image, "Texture absente.")
        report("Envoi de la texture au groupe " .. meta.groupId .. "…")
        local result, id = Assets:CreateAssetAsync(image, Enum.AssetType.Image, {
            CreatorId = tonumber(meta.groupId), CreatorType = Enum.AssetCreatorType.Group,
            Name = meta.name, Description = "Texture"
        })
        assert(result == Enum.CreateAssetResult.Success, "Envoi interrompu (" .. tostring(result) .. "). Vérifie ton inventaire avant de réessayer.")
        meta.textureId = type(id) == "number" and string.format("%.0f", id) or tostring(id)
        assert(validId(meta.textureId), "Vérifie l'ID créé dans ton inventaire.")
        print("RayroStudio / ID Image " .. meta.textureId)
        setTexture(copy, meta.textureId)
    end
    -- Ni la caméra ni les paramètres de la miniature ne sont recréés.
    assert(checkTemplate(template) == h and Run:IsEdit(), "Le modèle ou la session a changé.")
    local xmax = h.Position.X
    for _, obj in ipairs(workspace:GetDescendants()) do
        local part = handleOf(obj)
        if part then xmax = math.max(xmax, part.Position.X) end
    end
    copy.Handle.CFrame = h.CFrame + Vector3.new(xmax - h.Position.X + math.max(3, h.Size.X + 0.5), 0, 0)
    local record = assert(History:TryBeginRecording("RayroUGC", "Dupliquer un masque"), "Action Studio en cours. Réessaie.")
    local ok, err = pcall(function() copy.Parent = template.Parent end)
    History:FinishRecording(record, ok and Enum.FinishRecordingOperation.Commit or Enum.FinishRecordingOperation.Cancel)
    if not ok then error(err) end
    Selection:Set({copy})
    return copy
end

local toolbar = plugin:CreateToolbar("RayroStudio UGC")
local button = toolbar:CreateButton("RayroUGC", "Préparer les accessoires", "", "Masques")
button.ClickableWhenViewportHidden = true
local dock = plugin:CreateDockWidgetPluginGuiAsync("RayroStudioUGC_v1",
    DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, false, false, 385, 650, 310, 420))
dock.Title = "RayroStudio • UGC"
button.Click:Connect(function() dock.Enabled = not dock.Enabled end)
local panel = Instance.new("ScrollingFrame")
panel.Size = UDim2.fromScale(1,1)
panel.CanvasSize = UDim2.new()
panel.AutomaticCanvasSize = Enum.AutomaticSize.Y
panel.ScrollBarThickness = 4
panel.BackgroundColor3 = Color3.fromRGB(21,22,27)
panel.BorderSizePixel = 0
panel.Parent = dock
local stack = Instance.new("UIListLayout")
stack.HorizontalAlignment = Enum.HorizontalAlignment.Center
stack.SortOrder = Enum.SortOrder.LayoutOrder
stack.Padding = UDim.new(0,8)
stack.Parent = panel
local n = 0
local function row(class, text, height, highlight)
    n = n + 1
    local obj = Instance.new(class)
    obj.LayoutOrder = n
    obj.Size = UDim2.new(1,-28,0,height)
    obj.BackgroundColor3 = highlight and Color3.fromRGB(188,166,255) or Color3.fromRGB(43,44,52)
    obj.BorderSizePixel = 0
    if class == "ImageLabel" then
        obj.ScaleType = Enum.ScaleType.Fit
    else
        obj.Text = text
        obj.TextWrapped = true
        obj.Font = Enum.Font.GothamMedium
        obj.TextSize = 14
        obj.TextColor3 = highlight and Color3.fromRGB(23,18,36) or Color3.fromRGB(237,236,245)
        if class == "TextLabel" then
            obj.BackgroundTransparency = 1
            obj.AutomaticSize = Enum.AutomaticSize.Y
        end
    end
    Instance.new("UICorner", obj).CornerRadius = UDim.new(0,7)
    obj.Parent = panel
    return obj
end
row("TextLabel", "Ouvre la place UGC en mode édition.", 38)
local loadFile = row("TextButton", "Ouvrir un fichier .rayro", 36)
local codeBox = row("TextBox", "", 34)
codeBox.PlaceholderText = "Ou colle ton Code Studio"
codeBox.ClearTextOnFocus = false
codeBox.TextSize = 12
local receive = row("TextButton", "Charger ce code", 32)
local preview = row("ImageLabel", "", 125)
local details = row("TextLabel", "Aucune texture chargée", 52)
local description = row("TextBox", "", 60)
description.PlaceholderText = "Description à copier pour Roblox"
description.MultiLine = true
description.TextEditable = false
description.ClearTextOnFocus = false
local reference = row("TextLabel", "Vérifie la nouvelle caméra du modèle.", 38)
local automatic = row("TextButton", "Proposer le plus à droite (+X)", 32)
local manual = row("TextButton", "Utiliser l’accessoire sélectionné", 32)
local apply = row("TextButton", "Préparer le masque", 42, true)
local status = row("TextLabel", "La soumission Marketplace reste manuelle.", 65)
local meta, image, source, busy, pending
local function report(text, failed)
    status.Text = text
    status.TextColor3 = failed and Color3.fromRGB(255,154,154) or Color3.fromRGB(199,181,255)
end
local function display()
    reference.Text = source and ("Modèle • " .. source:GetFullName() .. "\nVérifie sa nouvelle caméra.") or "Choisis le modèle récent."
    if meta then
        local later = meta.scheduledAt > DateTime.now().UnixTimestampMillis
        local when = later and DateTime.fromUnixTimestampMillis(meta.scheduledAt):FormatLocalTime("DD/MM/YYYY HH:mm", "fr-fr") or "maintenant"
        details.Text = meta.name .. "   •   " .. (meta.price and (tostring(meta.price) .. " R$") or "Prix libre") ..
            "\nGroupe " .. meta.groupId .. "   •   " .. when ..
            (meta.textureId ~= "" and ("\nImage " .. meta.textureId) or "")
        description.Text = meta.description
        if pending then apply.Text = "Annuler la programmation"
        elseif later then apply.Text = meta.textureId == "" and "Programmer l’envoi de l’image et la copie" or "Programmer la copie"
        else apply.Text = meta.textureId == "" and "Envoyer l’image au groupe et dupliquer" or "Dupliquer avec cet ID Image" end
    end
end
local function guarded(fn)
    if busy then return end
    busy = true
    local ok, err = pcall(fn)
    busy = false
    if not ok then report(tostring(err), true) end
    display()
end
local function choose(item)
    source = nil
    checkTemplate(item)
    source = item
    report("Vérifie la texture et le groupe avant de confirmer.")
end
local function loadJob(raw)
    local data, pixels = unpackJob(raw)
    if image then image:Destroy() end
    meta, image, source = data, pixels, nil
    if image then preview.ImageContent = Content.fromObject(image)
    else preview.Image = "rbxassetid://" .. meta.textureId end
    choose(rightmost())
end
loadFile.Activated:Connect(function()
    if pending then return end
    guarded(function()
        local file = Studio:PromptImportFileAsync({"rayro"})
        if file then loadJob(file:GetBinaryContents()) end
    end)
end)
receive.Activated:Connect(function()
    if pending then return end
    guarded(function()
        local code = codeBox.Text
        codeBox.Text = ""
        report("Récupération du masque…")
        loadJob(receiveJob(code))
    end)
end)
automatic.Activated:Connect(function()
    if not pending then guarded(function() source = nil; choose(rightmost()) end) end
end)
manual.Activated:Connect(function()
    if not pending then guarded(function()
        local obj = Selection:Get()[1]
        choose(obj and (obj:IsA("Accessory") and obj or obj:FindFirstAncestorOfClass("Accessory")))
    end) end
end)
local function execute()
    local copy = createCopy(source, meta, image, report)
    report("Copie créée et sélectionnée. Vérifie la miniature dans Save to Roblox → Avatar Asset. La mise en vente se fait après modération.")
    source = copy
end
apply.Activated:Connect(function()
    guarded(function()
        if pending then pending = nil; report("Programmation annulée."); return end
        assert(meta and source, "Charge un fichier et choisis le modèle récent.")
        checkTemplate(source)
        assert(Run:IsEdit(), "Arrête le test avant de continuer.")
        if meta.scheduledAt <= DateTime.now().UnixTimestampMillis then execute(); return end
        local token = {}
        pending = token
        report("Laisse cette place ouverte en mode édition jusqu’à l’heure prévue. Fermer Studio annule la tâche.")
        task.spawn(function()
            while pending == token do
                local remaining = (meta.scheduledAt - DateTime.now().UnixTimestampMillis)/1000
                if remaining <= 0 and not busy then
                    pending = nil
                    guarded(execute)
                    return
                end
                task.wait(math.clamp(remaining, 0.2, 10))
            end
        end)
    end)
end)
plugin.Unloading:Connect(function()
    pending = nil
    if image then image:Destroy() end
end)
